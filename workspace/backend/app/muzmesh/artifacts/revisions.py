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
from sqlalchemy.exc import IntegrityError

from app.models import FileRecord
from app.muzmesh.artifacts.models import ArtifactRevision
from app.storage import get_file_store


def revise_enabled() -> bool:
    return os.environ.get("MUZMESH_ARTIFACT_REVISE", "1").strip().lower() not in ("0", "false", "off", "no")


TEXT_TYPES = ("text/", "application/json", "application/xml", "application/javascript", "image/svg+xml")


def is_text(content_type: str | None) -> bool:
    return bool(content_type) and content_type.split(";")[0].strip().startswith(TEXT_TYPES)


def lock(db, record: FileRecord) -> None:
    """Serialize writers of one file (Postgres row lock; a no-op on SQLite)."""
    db.execute(select(FileRecord.id).where(FileRecord.id == record.id).with_for_update())


def _latest(db, file_id, any_status=False):
    q = select(ArtifactRevision).where(ArtifactRevision.file_id == file_id)
    if not any_status:
        q = q.where(ArtifactRevision.status == "published")
    return db.scalars(q.order_by(ArtifactRevision.number.desc()).limit(1)).first()


def head(db, file_id):
    return _latest(db, file_id)


def read(rev: ArtifactRevision) -> bytes:
    return get_file_store().read(rev.storage_key)


def by_sha(db, file_id, sha: str):
    return db.scalars(select(ArtifactRevision).where(
        ArtifactRevision.file_id == file_id, ArtifactRevision.status == "published",
        ArtifactRevision.sha256 == (sha or "").strip().lower(),
    ).order_by(ArtifactRevision.number.desc()).limit(1)).first()


def last_by(db, file_id, author: str):
    return db.scalars(select(ArtifactRevision).where(
        ArtifactRevision.file_id == file_id, ArtifactRevision.status == "published", ArtifactRevision.author == author,
    ).order_by(ArtifactRevision.number.desc()).limit(1)).first()


def snapshot(db, record: FileRecord, data: bytes, author: str, note: str | None = None, created_at=None,
             status: str = "published", base_id: str | None = None) -> ArtifactRevision:
    latest = _latest(db, record.id)
    newest = _latest(db, record.id, any_status=True)
    sha = hashlib.sha256(data).hexdigest()
    if status == "published" and latest is not None and latest.sha256 == sha and note is None:
        return latest  # nothing changed
    rev_id = str(uuid.uuid4())
    name = record.filename.rsplit("/", 1)[-1]
    key = get_file_store().save(str(record.workspace_id), f"rev-{rev_id}", name, data)
    # The row lock serializes writers on Postgres; the retry covers databases without one.
    for attempt in range(8):
        rev = ArtifactRevision(
            id=rev_id, workspace_id=str(record.workspace_id), file_id=record.id,
            number=(newest.number + 1) if newest else 1, parent_id=latest.id if latest else None,
            status=status, base_id=base_id,
            author=author or record.uploaded_by, sha256=sha, size=len(data),
            content_type=record.content_type, storage_key=key, note=note,
            created_at=created_at or datetime.now(timezone.utc),
        )
        try:
            with db.begin_nested():
                db.add(rev)
                db.flush()
            return rev
        except IntegrityError:
            if attempt == 7:
                raise
            newest, latest = _latest(db, record.id, any_status=True), _latest(db, record.id)
    return rev


def ensure_baseline(db, record: FileRecord) -> None:
    """Before the first change, keep the file as it was."""
    if db.scalar(select(func.count()).select_from(ArtifactRevision).where(ArtifactRevision.file_id == record.id)):
        return
    try:
        data = get_file_store().read(record.storage_key)
    except FileNotFoundError:
        return
    snapshot(db, record, data, record.uploaded_by or record.owner, note="original", created_at=record.created_at)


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


def same_name_in_thread(db, workspace_id, filename: str, channel: str | None, requested: str | None = None):
    """The live file an agent's write of `filename` in this thread refers to.

    A bare requested name ("spec.md") lands in each writer's own default folder,
    so in a thread it matches that name in any folder. An explicit path matches
    that path (ignoring the time stamp).
    """
    if not channel or not revise_enabled():
        return None
    stamped = _STAMPED.match(filename)
    bare = bool(requested) and "/" not in requested and stamped is not None
    name = stamped["name"] if stamped else filename
    pattern = f"%{name}" if bare else (f"{stamped['folder']}%_{name}" if stamped else filename)
    candidates = db.scalars(select(FileRecord).where(
        FileRecord.workspace_id == str(workspace_id), FileRecord.status == "active",
        FileRecord.channel_name == channel, FileRecord.filename.like(pattern.replace("\\", "\\\\"), escape="\\"),
    ).order_by(FileRecord.created_at.desc()).limit(50))
    for f in candidates:
        other = _STAMPED.match(f.filename)
        if _same_name(f.filename, filename) or (bare and other is not None and other["name"] == name):
            return f
    return None


def history(db, file_id: str) -> list[ArtifactRevision]:
    return list(db.scalars(select(ArtifactRevision).where(ArtifactRevision.file_id == file_id)
                           .order_by(ArtifactRevision.number.desc()).limit(200)))


def serialize(rev: ArtifactRevision) -> dict:
    return {
        "id": rev.id, "number": rev.number, "parentId": rev.parent_id, "author": rev.author,
        "sha256": rev.sha256, "size": rev.size, "contentType": rev.content_type, "note": rev.note,
        "createdAt": rev.created_at.isoformat() if rev.created_at else None,
        "status": rev.status or "published", "baseId": rev.base_id,
    }
