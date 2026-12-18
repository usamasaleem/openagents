# -*- coding: utf-8 -*-
"""Record, list and restore file revisions.

Called from two places in ``routers/files.py``: an edit (PUT content) and an
agent writing a file name that already exists in the same thread, which now
updates that file instead of adding a duplicate (``MUZMESH_ARTIFACT_REVISE=0``
turns that off). The first change also saves what the file was before it.
"""
import hashlib
import re
import os
import uuid
from datetime import datetime, timezone

from sqlalchemy import func, select

from app.models import FileRecord
from app.muzmesh.artifacts.models import ArtifactRevision
from app.storage import get_file_store


def revise_enabled() -> bool:
    return os.environ.get("MUZMESH_ARTIFACT_REVISE", "1").strip().lower() not in ("0", "false", "off", "no")


def _latest(db, file_id):
    return db.scalars(select(ArtifactRevision).where(ArtifactRevision.file_id == file_id)
                      .order_by(ArtifactRevision.number.desc()).limit(1)).first()


def snapshot(db, record: FileRecord, data: bytes, author: str, note: str | None = None, created_at=None) -> ArtifactRevision:
    latest = _latest(db, record.id)
    sha = hashlib.sha256(data).hexdigest()
    if latest is not None and latest.sha256 == sha and note is None:
        return latest  # nothing changed
    rev_id = str(uuid.uuid4())
    name = record.filename.rsplit("/", 1)[-1]
    key = get_file_store().save(str(record.workspace_id), f"rev-{rev_id}", name, data)
    rev = ArtifactRevision(
        id=rev_id, workspace_id=str(record.workspace_id), file_id=record.id,
        number=(latest.number + 1) if latest else 1, parent_id=latest.id if latest else None,
        author=author or record.uploaded_by, sha256=sha, size=len(data),
        content_type=record.content_type, storage_key=key, note=note,
        created_at=created_at or datetime.now(timezone.utc),
    )
    db.add(rev)
    db.flush()
    return rev


def ensure_baseline(db, record: FileRecord) -> None:
    """Before the first change, keep the file as it was."""
    if db.scalar(select(func.count()).select_from(ArtifactRevision).where(ArtifactRevision.file_id == record.id)):
        return
    try:
        data = get_file_store().read(record.storage_key)
    except FileNotFoundError:
        return
    snapshot(db, record, data, record.owner or record.uploaded_by, note="original", created_at=record.created_at)


def write_current(record: FileRecord, data: bytes) -> None:
    """Overwrite the file at its own storage key, so every link keeps working."""
    workspace_part, _, rest = record.storage_key.partition("/")
    key_file_id, _, storage_name = rest.partition("/")
    record.storage_key = get_file_store().save(workspace_part, key_file_id, storage_name, data)
    record.size = len(data)


# A bare name is stored as "<folder>/<YYYYMMDD_HHMMSS>_<name>" (files._organize_filename),
# so the same name written a second later differs only in that stamp.
_STAMPED = re.compile(r"^(?P<folder>.*/)\d{8}_\d{6}_(?P<name>[^/]+)$")


def _same_name(a: str, b: str) -> bool:
    if a == b:
        return True
    ma, mb = _STAMPED.match(a), _STAMPED.match(b)
    return bool(ma and mb and ma["folder"] == mb["folder"] and ma["name"] == mb["name"])


def same_name_in_thread(db, workspace_id, filename: str, channel: str | None):
    """The live file an agent's write of `filename` in this thread refers to."""
    if not channel or not revise_enabled():
        return None
    stamped = _STAMPED.match(filename)
    pattern = f"{stamped['folder']}%_{stamped['name']}" if stamped else filename
    candidates = db.scalars(select(FileRecord).where(
        FileRecord.workspace_id == str(workspace_id), FileRecord.status == "active",
        FileRecord.channel_name == channel, FileRecord.filename.like(pattern.replace("\\", "\\\\"), escape="\\"),
    ).order_by(FileRecord.created_at.desc()).limit(50))
    return next((f for f in candidates if _same_name(f.filename, filename)), None)


def history(db, file_id: str) -> list[ArtifactRevision]:
    return list(db.scalars(select(ArtifactRevision).where(ArtifactRevision.file_id == file_id)
                           .order_by(ArtifactRevision.number.desc()).limit(200)))


def serialize(rev: ArtifactRevision) -> dict:
    return {
        "id": rev.id, "number": rev.number, "parentId": rev.parent_id, "author": rev.author,
        "sha256": rev.sha256, "size": rev.size, "contentType": rev.content_type, "note": rev.note,
        "createdAt": rev.created_at.isoformat() if rev.created_at else None,
    }
