"""Save a complete upload and its statistics, cleaning up files on rollback."""

import logging
import os
import uuid

from django.db import transaction

from .models import Section, StoredFile
from .utils import remove_exif_and_get_file

logger = logging.getLogger(__name__)


def save_upload(form, files, multi_upload=False):
    pending_files = []
    sections = []
    batch_id = uuid.uuid4() if multi_upload else None
    prototype = form.save(commit=False)

    def create_section():
        section = Section.objects.create(
            title=prototype.title,
            lifetime_days=prototype.lifetime_days,
            keep_original_filenames=prototype.keep_original_filenames,
            password_hash=prototype.password_hash,
            batch_id=batch_id,
        )
        sections.append(section)
        return section

    try:
        with transaction.atomic():
            shared_section = None if multi_upload else create_section()
            for uploaded_file in files:
                section = create_section() if multi_upload else shared_section
                _, content = remove_exif_and_get_file(uploaded_file)
                stored_file = StoredFile(section=section)
                pending_files.append(stored_file)
                # Assign the storage name before the database save, so a failed
                # statistics insert can still clean up the physical file.
                stored_file.file.save(uploaded_file.name, content, save=False)
                stored_file.original_name = os.path.basename(
                    uploaded_file.name
                    if section.keep_original_filenames
                    else stored_file.file.name
                )
                stored_file.save()
    except Exception:
        for stored_file in pending_files:
            if stored_file.file and stored_file.file._committed:
                try:
                    stored_file.file.storage.delete(stored_file.file.name)
                except Exception:
                    logger.exception("Could not remove a file after upload rollback")
        raise

    return sections, batch_id
