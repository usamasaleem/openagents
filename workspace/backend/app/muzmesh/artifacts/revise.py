"""An agent writing a file name that already exists in its thread updates that file."""
from app.muzmesh.artifacts import revisions
from app.response import success_response
from app.services.access_model import allowed, resource_for_file


async def revise_upload(db, workspace, viewer, body, filename, data, token):
    from app.routers.files import _access_meta, _emit_event, _file_event_route, _owner_for
    from openagents.core.onm_events import Event
    if viewer.kind != "agent" or body.post_to_channel:
        return None
    record = revisions.same_name_in_thread(db, workspace.id, filename, body.channel_name)
    if record is None or record.content_type != body.content_type:
        return None
    if not allowed(db, viewer, resource_for_file(record), "act", str(workspace.id)):
        return None  # can't change it: add a new file, as before
    revisions.ensure_baseline(db, record)
    revisions.write_current(record, data)
    author = _owner_for(viewer, body.source) or viewer.label
    rev = revisions.snapshot(db, record, data, author)
    db.commit()
    await _emit_event(Event(
        type="workspace.file.updated", **_file_event_route(record, body.source or viewer.label, author),
        payload={"file_id": record.id, "filename": record.filename, "content_type": record.content_type, "size": record.size},
    ), workspace, db, token=token or workspace.password_hash)
    return success_response({
        "id": record.id, "filename": record.filename, "content_type": record.content_type, "size": record.size,
        "uploaded_by": record.uploaded_by, "channel_name": record.channel_name,
        "created_at": record.created_at.isoformat() if record.created_at else None,
        "posted_to_channel": False, "revised": True, "revision": rev.number,
        **_access_meta(db, workspace.id, viewer, record),
    })
