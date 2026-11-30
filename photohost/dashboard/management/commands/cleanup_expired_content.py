"""Remove expired content even when no new uploads arrive."""

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from photohostapp.lifecycle import expired_sections
from secret_notes.models import SecretNote


class Command(BaseCommand):
    help = "Delete expired sections, their files, and notes; retain deletion statistics."

    def handle(self, *args, **options):
        now = timezone.now()
        with transaction.atomic():
            _, sections = expired_sections(now).delete()
            _, notes = SecretNote.objects.filter(expires_at__lte=now).delete()
        section_count = sections.get("photohostapp.Section", 0)
        file_count = sections.get("photohostapp.StoredFile", 0)
        note_count = notes.get("secret_notes.SecretNote", 0)
        self.stdout.write(
            self.style.SUCCESS(
                f"Deleted {section_count} expired sections, "
                f"{file_count} files, and {note_count} notes."
            )
        )
