"""Activity is date-filtered; inventory describes all unexpired content now."""

from django.db.models import Count, Q
from django.utils import timezone

from photohostapp.lifecycle import available_sections
from photohostapp.models import StoredFile
from secret_notes.models import SecretNote

from .models import DashboardContentStat


def content_statistics(start_dt, end_dt, now=None):
    now = now or timezone.now()
    created = Q(created_at__gte=start_dt, created_at__lt=end_dt)
    deleted = Q(deleted_at__gte=start_dt, deleted_at__lt=end_dt)
    activity = {
        row["content_type"]: row
        for row in DashboardContentStat.objects.filter(created | deleted).values("content_type").annotate(
            created=Count("pk", filter=created),
            deleted=Count("pk", filter=deleted),
        )
    }
    sections = available_sections(now)
    section_inventory = sections.aggregate(
        available=Count("pk"),
        protected=Count("pk", filter=~Q(password_hash="")),
    )
    result = {
        "sections_available": section_inventory["available"],
        "sections_password_protected": section_inventory["protected"],
        "files_available": StoredFile.objects.filter(
            section_id__in=sections.values("pk")
        ).count(),
        "notes_available": SecretNote.objects.filter(
            Q(expires_at__isnull=True) | Q(expires_at__gt=now)
        ).count(),
        "statistics_timezone": timezone.get_current_timezone_name(),
        "inventory_as_of": now,
    }
    for kind, prefix in (("file", "files"), ("section", "sections"), ("note", "notes")):
        counts = activity.get(kind, {})
        result[f"{prefix}_total"] = counts.get("created", 0)
        result[f"{prefix}_deleted"] = counts.get("deleted", 0)
    return result
