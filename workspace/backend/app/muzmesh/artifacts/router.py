"""Revision history for workspace files: list, read and restore."""
import base64
import hashlib
from typing import Optional

from fastapi import APIRouter, Depends, Header
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import FileRecord
from app.muzmesh.artifacts import revisions
from app.muzmesh.artifacts.models import ArtifactRevision
from app.response import ResponseCode, json_response, success_response
from app.services.access_model import allowed, resource_for_file
from app.storage import get_file_store

router = APIRouter(prefix="/v1/muzmesh/artifacts", tags=["Artifacts"])
MAX_INLINE = 5 * 1024 * 1024


def _load(db, network, file_id, token, authorization, right, source=None):
    from app.routers.files import _resolve_workspace, _verify_workspace_access, _viewer_for
    record = db.get(FileRecord, file_id)
    workspace = _resolve_workspace(db, network) if network else None
    # One answer for missing, deleted, elsewhere and hidden.
    missing = json_response(ResponseCode.NOT_FOUND, "File not found")
    if not record or record.status != "active" or not workspace or str(workspace.id) != str(record.workspace_id):
        return None, None, None, missing
    if not _verify_workspace_access(workspace, token, authorization):
        return None, None, None, json_response(ResponseCode.UNAUTHORIZED, "Invalid workspace credentials")
    viewer = _viewer_for(db, workspace, token, authorization, source)
    if not allowed(db, viewer, resource_for_file(record), "read", str(workspace.id)):
        return None, None, None, missing
    if right == "act" and not allowed(db, viewer, resource_for_file(record), "act", str(workspace.id)):
        return None, None, None, json_response(ResponseCode.FORBIDDEN, "No permission to change this file")
    return workspace, record, viewer, None


@router.get("/files/{file_id}/revisions")
def list_revisions(file_id: str, network: str, x_workspace_token: Optional[str] = Header(None),
                   authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    _, record, _, error = _load(db, network, file_id, x_workspace_token, authorization, "read")
    if error:
        return error
    return success_response({"revisions": [revisions.serialize(r) for r in revisions.history(db, record.id)]})


@router.get("/files/{file_id}/revisions/{revision_id}")
def read_revision(file_id: str, revision_id: str, network: str, x_workspace_token: Optional[str] = Header(None),
                  authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    _, record, _, error = _load(db, network, file_id, x_workspace_token, authorization, "read")
    if error:
        return error
    rev = db.get(ArtifactRevision, revision_id)
    if not rev or rev.file_id != record.id:
        return json_response(ResponseCode.NOT_FOUND, "Revision not found")
    if rev.size > MAX_INLINE:
        return json_response(ResponseCode.BAD_REQUEST, "This version is too large to open here")
    data = get_file_store().read(rev.storage_key)
    return success_response({**revisions.serialize(rev), "filename": record.filename,
                             "contentBase64": base64.b64encode(data).decode()})


class RestoreRequest(BaseModel):
    network: str
    revision_id: str
    # The version the person was looking at; a newer one wins instead of being overwritten.
    base_sha256: Optional[str] = None
    source: Optional[str] = None


@router.post("/files/{file_id}/restore")
async def restore(file_id: str, body: RestoreRequest, x_workspace_token: Optional[str] = Header(None),
                  authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    from app.routers.files import _emit_event, _file_event_route, _owner_for
    from openagents.core.onm_events import Event
    workspace, record, viewer, error = _load(db, body.network, file_id, x_workspace_token, authorization, "act", body.source)
    if error:
        return error
    db.execute(select(FileRecord).where(FileRecord.id == record.id).with_for_update())
    rev = db.get(ArtifactRevision, body.revision_id)
    if not rev or rev.file_id != record.id:
        return json_response(ResponseCode.NOT_FOUND, "Revision not found")
    store = get_file_store()
    try:
        current = store.read(record.storage_key)
    except FileNotFoundError:
        current = b""
    if body.base_sha256 and hashlib.sha256(current).hexdigest() != body.base_sha256.strip().lower():
        return json_response(ResponseCode.CONFLICT, "This file changed since you opened its history. Reload it to see the latest version.")
    revisions.ensure_baseline(db, record)
    data = store.read(rev.storage_key)
    revisions.write_current(record, data)
    record.content_type = rev.content_type
    author = _owner_for(viewer, body.source) or viewer.label
    new = revisions.snapshot(db, record, data, author, note=f"restored revision {rev.number}")
    db.commit()
    await _emit_event(Event(
        type="workspace.file.updated", **_file_event_route(record, viewer.label, author),
        payload={"file_id": record.id, "filename": record.filename, "content_type": record.content_type, "size": record.size},
    ), workspace, db, token=x_workspace_token or workspace.password_hash)
    return success_response({"revision": revisions.serialize(new), "sha256": new.sha256})
