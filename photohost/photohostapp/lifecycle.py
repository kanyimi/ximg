"""Shared expiry queries for inventory, listings, and cleanup."""

from datetime import timedelta

from django.db.models import DateTimeField, DurationField, ExpressionWrapper, F, IntegerField, Value
from django.db.models.functions import Cast
from django.utils import timezone

from .models import Section


def sections_with_expiry():
    lifetime = ExpressionWrapper(
        Cast(F("lifetime_days"), IntegerField()) * Value(timedelta(days=1)),
        output_field=DurationField(),
    )
    return Section.objects.annotate(
        expiry_time=ExpressionWrapper(
            F("created_at") + lifetime,
            output_field=DateTimeField(),
        )
    )


def available_sections(now=None):
    return sections_with_expiry().filter(expiry_time__gt=now or timezone.now())


def expired_sections(now=None):
    return sections_with_expiry().filter(expiry_time__lte=now or timezone.now())
