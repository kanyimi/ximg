"""Regression tests for activity dates, availability, and upload atomicity."""

from datetime import datetime, timedelta, timezone as datetime_timezone
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from django.core.files.base import ContentFile
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import RequestFactory, TestCase, TransactionTestCase, override_settings
from django.utils import timezone

from photohostapp.forms import SectionCreateForm
from photohostapp.models import Section, StoredFile
from photohostapp.uploads import save_upload
from secret_notes.models import SecretNote

from .models import DashboardContentStat
from .statistics import content_statistics
from .views import _dt_bounds, _parse_range, stats_partial


class ContentStatisticsTests(TestCase):
    def setUp(self):
        self.now = datetime(2026, 11, 29, 12, tzinfo=datetime_timezone.utc)
        self.start = self.now.replace(hour=0)
        self.end = self.start + timedelta(days=1)

    def statistics(self):
        return content_statistics(self.start, self.end, self.now)

    def test_deletions_are_filtered_by_event_date_for_every_type(self):
        for kind, prefix in (("file", "files"), ("section", "sections"), ("note", "notes")):
            DashboardContentStat.objects.create(
                content_type=kind, object_id="older-object",
                created_at=self.start - timedelta(days=10), deleted_at=self.start,
            )
            self.assertEqual(self.statistics()[f"{prefix}_deleted"], 1)
            self.assertEqual(self.statistics()[f"{prefix}_total"], 0)

    def test_period_end_is_exclusive_for_creation_and_deletion(self):
        for index, timestamp in enumerate((self.start, self.end)):
            DashboardContentStat.objects.create(
                content_type="file", object_id=str(index),
                created_at=timestamp, deleted_at=timestamp,
            )
        self.assertEqual(self.statistics()["files_total"], 1)
        self.assertEqual(self.statistics()["files_deleted"], 1)

    def test_inventory_is_global_and_excludes_expired_content(self):
        with patch("django.utils.timezone.now", return_value=self.now):
            active = Section.objects.create(
                created_at=self.now - timedelta(days=20), lifetime_days=180,
                password_hash="protected",
            )
            expired = Section.objects.create(
                created_at=self.now - timedelta(days=1), lifetime_days=1,
                password_hash="protected",
            )
            StoredFile.objects.create(section=active, original_name="live", file="live")
            StoredFile.objects.create(section=expired, original_name="expired", file="expired")
            SecretNote.objects.create(ciphertext="live", expires_at=None)
            SecretNote.objects.create(ciphertext="expired", expires_at=self.now)
        counts = self.statistics()
        self.assertEqual(counts["sections_total"], 0)
        self.assertEqual(counts["sections_available"], 1)
        self.assertEqual(counts["files_available"], 1)
        self.assertEqual(counts["sections_password_protected"], 1)
        self.assertEqual(counts["notes_available"], 1)

    def test_repeat_saves_and_cascade_deletions_are_not_double_counted(self):
        section = Section.objects.create()
        file = StoredFile.objects.create(section=section, original_name="test", file="test")
        file.save()
        section.save()
        self.assertEqual(DashboardContentStat.objects.count(), 2)
        section.delete()
        self.assertEqual(DashboardContentStat.objects.filter(deleted_at__isnull=False).count(), 2)

    def test_cleanup_command_without_upload_is_idempotent(self):
        now = timezone.now()
        section = Section.objects.create(created_at=now - timedelta(days=2), lifetime_days=1)
        StoredFile.objects.create(section=section, original_name="expired", file="expired")
        note = SecretNote.objects.create(ciphertext="expired", expires_at=now - timedelta(seconds=1))
        call_command("cleanup_expired_content", stdout=StringIO())
        self.assertFalse(Section.objects.filter(pk=section.pk).exists())
        self.assertFalse(SecretNote.objects.filter(pk=note.pk).exists())
        self.assertEqual(DashboardContentStat.objects.filter(deleted_at__isnull=False).count(), 3)
        timestamps = list(DashboardContentStat.objects.values_list("deleted_at", flat=True))
        call_command("cleanup_expired_content", stdout=StringIO())
        self.assertEqual(list(DashboardContentStat.objects.values_list("deleted_at", flat=True)), timestamps)

    def test_empty_database_returns_zeroes(self):
        for key, value in self.statistics().items():
            if key.endswith(("_total", "_deleted", "_available", "_protected")):
                self.assertEqual(value, 0, key)

    def test_view_explains_inventory_and_timezone(self):
        request = RequestFactory().get("/dashboard/partials/stats/", {
            "start": "2026-11-29", "end": "2026-11-29",
        })
        with patch("dashboard.views._get_server_stats", return_value={}):
            response = stats_partial.__wrapped__(request)
        self.assertContains(response, "Available now")
        self.assertContains(response, "Uploaded in period")
        self.assertContains(response, "UTC")

    def test_statistics_labels_are_translated_in_all_supported_languages(self):
        from django.utils.translation import override

        expected = {
            "ru": "Доступно сейчас",
            "es": "Disponibles ahora",
            "uk": "Доступно зараз",
        }
        request = RequestFactory().get("/dashboard/partials/stats/")
        for language, label in expected.items():
            with self.subTest(language=language), override(language):
                with patch("dashboard.views._get_server_stats", return_value={}):
                    response = stats_partial.__wrapped__(request)
                self.assertContains(response, label)

    def test_inclusive_dates_and_invalid_ranges(self):
        factory = RequestFactory()
        start, end = _parse_range(factory.get("/", {"start": "2026-11-29", "end": "2026-11-29"}))
        lower, upper = _dt_bounds(start, end)
        self.assertEqual(upper - lower, timedelta(days=1))
        with self.assertRaises(ValueError):
            _parse_range(factory.get("/", {"start": "2026-11-30", "end": "2026-11-29"}))


class LedgerAtomicityTests(TransactionTestCase):
    def test_failed_section_ledger_insert_rolls_back_autocommit_save(self):
        with patch("dashboard.signals.DashboardContentStat.objects.using", side_effect=RuntimeError("ledger failure")):
            with self.assertRaises(RuntimeError):
                Section.objects.create()
        self.assertFalse(Section.objects.exists())

    def test_failed_file_ledger_insert_rolls_back_autocommit_save(self):
        section = Section.objects.create()
        with patch("dashboard.signals.DashboardContentStat.objects.using", side_effect=RuntimeError("ledger failure")):
            with self.assertRaises(RuntimeError):
                StoredFile.objects.create(section=section, original_name="test", file="test")
        self.assertFalse(StoredFile.objects.exists())


class UploadAtomicityTests(TestCase):
    def setUp(self):
        self.directory = TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        temporary_settings = override_settings(MEDIA_ROOT=self.directory.name)
        temporary_settings.enable()
        self.addCleanup(temporary_settings.disable)

    def form(self, multi=False):
        form = SectionCreateForm({
            "lifetime_days": 7, "keep_original_filenames": True,
            "multi_upload": multi, "set_password": True,
            "section_password": "test-password",
        })
        self.assertTrue(form.is_valid(), form.errors)
        return form

    def files(self):
        return [SimpleUploadedFile(f"test-{index}.txt", b"test") for index in range(2)]

    def test_normal_upload_preserves_names_password_and_counts_once(self):
        with patch("photohostapp.uploads.remove_exif_and_get_file", side_effect=lambda f: (f.name, ContentFile(b"test"))):
            sections, batch = save_upload(self.form(), self.files())
        self.assertIsNone(batch)
        self.assertEqual(len(sections), 1)
        self.assertTrue(sections[0].check_section_password("test-password"))
        names = list(StoredFile.objects.order_by("pk").values_list("original_name", flat=True))
        self.assertEqual(names, ["test-0.txt", "test-1.txt"])
        self.assertEqual(DashboardContentStat.objects.filter(content_type="file").count(), 2)
        self.assertEqual(DashboardContentStat.objects.filter(content_type="section").count(), 1)

    def test_multi_upload_uses_distinct_sections_and_shared_batch(self):
        with patch("photohostapp.uploads.remove_exif_and_get_file", side_effect=lambda f: (f.name, ContentFile(b"test"))):
            sections, batch = save_upload(self.form(True), self.files(), multi_upload=True)
        self.assertEqual(len({section.slug for section in sections}), 2)
        self.assertTrue(all(section.batch_id == batch for section in sections))
        self.assertTrue(all(section.files.count() == 1 for section in sections))
        self.assertEqual(DashboardContentStat.objects.count(), 4)

    def test_processing_failure_rolls_back_normal_and_multi_uploads(self):
        for multi in (False, True):
            with self.subTest(multi=multi):
                with patch("photohostapp.uploads.remove_exif_and_get_file", side_effect=[("test", ContentFile(b"test")), ValueError("processing failed")]):
                    with self.assertRaises(ValueError):
                        save_upload(self.form(multi), self.files(), multi_upload=multi)
                self.assertFalse(Section.objects.exists())
                self.assertFalse(StoredFile.objects.exists())
                self.assertFalse(DashboardContentStat.objects.exists())
                self.assertFalse(any(path.is_file() for path in Path(self.directory.name).rglob("*")))

    def test_file_ledger_failure_also_removes_the_written_file(self):
        from dashboard.signals import track_stored_file_created
        from django.db.models.signals import post_save

        def fail_after_file_save(sender, instance, created, **kwargs):
            if created:
                raise RuntimeError("ledger failed")

        post_save.disconnect(track_stored_file_created, sender=StoredFile)
        post_save.connect(fail_after_file_save, sender=StoredFile)
        try:
            with patch("photohostapp.uploads.remove_exif_and_get_file", return_value=("test", ContentFile(b"test"))):
                with self.assertRaises(RuntimeError):
                    save_upload(self.form(), self.files())
        finally:
            post_save.disconnect(fail_after_file_save, sender=StoredFile)
            post_save.connect(track_stored_file_created, sender=StoredFile)
        self.assertFalse(Section.objects.exists())
        self.assertFalse(DashboardContentStat.objects.exists())
        self.assertFalse(any(path.is_file() for path in Path(self.directory.name).rglob("*")))

    def test_upload_endpoint_returns_error_without_partial_content(self):
        from photohostapp.views import create_section_and_upload

        request = RequestFactory().post("/en/", {
            "lifetime_days": 7,
            "files": self.files(),
        }, HTTP_X_REQUESTED_WITH="XMLHttpRequest")
        request.session = {}
        with patch("photohostapp.uploads.remove_exif_and_get_file", side_effect=ValueError("processing failed")):
            with self.assertLogs("photohostapp.views", level="ERROR"):
                response = create_section_and_upload(request)
        self.assertEqual(response.status_code, 500)
        self.assertFalse(Section.objects.exists())
        self.assertFalse(DashboardContentStat.objects.exists())
        self.assertEqual(request.session, {})

    def test_upload_endpoint_preserves_batch_session_and_redirect(self):
        import json
        from photohostapp.views import create_section_and_upload

        request = RequestFactory().post("/en/", {
            "lifetime_days": 7,
            "multi_upload": True,
            "files": self.files(),
        }, HTTP_X_REQUESTED_WITH="XMLHttpRequest")
        request.session = {}
        with patch("photohostapp.uploads.remove_exif_and_get_file", side_effect=lambda f: (f.name, ContentFile(b"test"))):
            response = create_section_and_upload(request)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(Section.objects.count(), 2)
        self.assertEqual(StoredFile.objects.count(), 2)
        self.assertIn("redirect_url", json.loads(response.content))
        self.assertTrue(any(key.startswith("multi_upload_batch_") for key in request.session))
