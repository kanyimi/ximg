"""Prepare the same file metadata for section and dashboard previews."""

import mimetypes
import os

from django.utils.translation import gettext as _

IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".tiff", ".avif", ".ico"}
TEXT_PREVIEW_LIMIT = 1024 * 1024


def prepare_file_preview(stored_file, read_text=True):
    name = stored_file.file.name or stored_file.original_name
    extension = os.path.splitext(name)[1].lower()
    mime, _ = mimetypes.guess_type(name)
    stored_file.is_image = bool((mime and mime.startswith("image/")) or extension in IMAGE_EXTENSIONS)
    stored_file.is_text = extension == ".txt"
    stored_file.is_pdf = extension == ".pdf" or mime == "application/pdf"
    stored_file.is_previewable = stored_file.is_image or stored_file.is_text or stored_file.is_pdf
    stored_file.preview_type = "file"
    stored_file.text_preview = ""

    if stored_file.is_image:
        stored_file.preview_type = "image"
    elif stored_file.is_pdf:
        stored_file.preview_type = "pdf"
    elif stored_file.is_text:
        stored_file.preview_type = "text"
        if read_text:
            try:
                with stored_file.file.open("rb") as stream:
                    stored_file.text_preview = stream.read(TEXT_PREVIEW_LIMIT).decode("utf-8", errors="replace")
            except (OSError, ValueError):
                stored_file.text_preview = _("Unable to load text preview.")
    return stored_file
