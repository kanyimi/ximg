"""Fallback expiry cleanup when a section is saved."""

import logging

from django.db.models.signals import pre_save
from django.dispatch import receiver

from .models import Section

logger = logging.getLogger(__name__)


@receiver(pre_save, sender=Section)
def cleanup_expired_on_save(sender, instance, raw=False, **kwargs):
    if raw:
        return

    from .lifecycle import expired_sections

    expired = expired_sections().using(kwargs.get("using", "default"))
    if instance.pk:
        expired = expired.exclude(pk=instance.pk)
    _, deleted = expired.delete()
    count = deleted.get("photohostapp.Section", 0)
    if count:
        logger.info("Cleaned up %s expired sections", count)
