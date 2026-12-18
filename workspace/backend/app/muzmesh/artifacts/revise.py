"""An agent writing a file name that already exists in its thread updates that file."""
from app.muzmesh.artifacts import revisions
from app.response import success_response
from app.services.access_model import allowed, resource_for_file


async def revise_upload(db, workspace, viewer, body, filename, data, token):
    from app.routers.files import _access_meta, _emit_event, _file_event_route, _owner_for
    from openagents.core.onm_events import Event
    if viewer.kind != "agent" or body.post_to_channel:
        return None
    record = revisions.same_name_in_thread(db, workspace.id, filename, body.channel_name, body.filename)
    if record is None or record.content_type != body.content_type:
        return None
    if not allowed(db, viewer, resource_for_file(record), "act", str(workspace.id)):
        return None  # can't change it: add a new file, as before
    from app.muzmesh.artifacts.collab import agent_write
    from app.storage import get_file_store
    revisions.lock(db, record)
    revisions.ensure_baseline(db, record)
    author = _owner_for(viewer, body.source) or viewer.label
    try:
        current = get_file_store().read(record.storage_key)
    except FileNotFoundError:
        current = b""
    action, value, extra = agent_write(db, record, author, current, data)
    if action == "propose":
        latest = revisions.head(db, record.id)
        rev = revisions.snapshot(db, record, data, author, note=f"clashes with v{latest.number}", status="proposed", base_id=value.id)
        _notify_proposal(db, workspace, record, viewer, rev, latest)
        db.commit()
        return success_response({
            "id": record.id, "filename": record.filename, "content_type": record.content_type, "size": record.size,
            "uploaded_by": record.uploaded_by, "channel_name": record.channel_name,
            "created_at": record.created_at.isoformat() if record.created_at else None,
            "posted_to_channel": False, "revised": False, "proposed": True, "revision": rev.number,
            "message": f"The file changed since your last version (now v{latest.number}) and your edit overlaps those changes. "
                       f"It was saved as proposed v{rev.number} for a person to accept; the file was not changed.",
            **_access_meta(db, workspace.id, viewer, record),
        })
    data = value
    revisions.write_current(record, data)
    rev = revisions.snapshot(db, record, data, author, note=extra)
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


def _notify_proposal(db, workspace, record, viewer, rev, latest):
    if not record.channel_name:
        return
    from app.mods.workspace_mod import _post_system_notice
    import re
    name = re.sub(r"^\d{8}_\d{6}_", "", record.filename.rsplit("/", 1)[-1])
    _post_system_notice(db, workspace, record.channel_name,
        f"{viewer.agent_name or viewer.label} edited {name} from an older version, and the edit overlaps newer changes (v{latest.number}). "
        f"It was kept as proposed v{rev.number}; open the file's version history to accept or reject it.",
        "artifact_proposal")
