"""Delegation status for a thread, and who has the workspace open."""
import time
from typing import Optional

from fastapi import APIRouter, Depends, Header
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User, WorkspaceMember, WorkspaceMembership
from app.muzmesh.collab.delegations import derive
from app.muzmesh.collab.guard import chain_limit
from app.muzmesh.collab.models import PresenceRecord
from app.response import ResponseCode, json_response, success_response
from app.routers.sharing import _get_channel, _load
from app.services.access_model import can_view_channel

router = APIRouter(prefix="/v1/muzmesh/collab", tags=["Collaboration"])
ONLINE_MS = 75_000


@router.get("/delegations")
def delegations(network: str, channel: str, x_workspace_token: Optional[str] = Header(None),
                authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    ctx, error = _load(db, network, x_workspace_token, authorization)
    if error:
        return error
    row = _get_channel(db, ctx, channel)
    # Same answer for a missing thread and a hidden one.
    if row is None or not can_view_channel(db, ctx.wid, ctx.viewer, row):
        return json_response(ResponseCode.NOT_FOUND, "Thread not found")
    entries = derive(db, str(ctx.workspace.id), row.name)
    offline = set(db.scalars(select(WorkspaceMember.agent_name).where(
        WorkspaceMember.workspace_id == ctx.workspace.id, WorkspaceMember.status != "online")))
    for entry in entries:
        entry["targetOffline"] = entry["to"] in offline
    return success_response({"delegations": entries, "chainLimit": chain_limit()})


@router.post("/presence")
def presence(network: str, authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    """Record that the caller is here and return who else is. Signed-in people only."""
    ctx, error = _load(db, network, None, authorization)
    if error:
        return error
    email = (ctx.viewer.email or "").lower()
    if ctx.viewer.kind != "human" or not email:
        return json_response(ResponseCode.FORBIDDEN, "Sign in to use presence")
    now = int(time.time() * 1000)
    mine = db.get(PresenceRecord, (str(ctx.workspace.id), email))
    if mine is None:
        db.add(PresenceRecord(workspace_id=str(ctx.workspace.id), email=email, seen_at=now))
    else:
        mine.seen_at = now
    db.commit()
    rows = db.execute(select(PresenceRecord.email, User.display_name)
                      .outerjoin(User, User.email == PresenceRecord.email)
                      .where(PresenceRecord.workspace_id == str(ctx.workspace.id),
                             PresenceRecord.seen_at >= now - ONLINE_MS)).all()
    members = {e.lower() for e in db.scalars(select(User.email).join(
        WorkspaceMembership, WorkspaceMembership.user_id == User.id).where(
        WorkspaceMembership.workspace_id == ctx.workspace.id))}
    members.add((ctx.workspace.creator_email or "").lower())
    return success_response({"people": [
        {"email": e, "name": name or e.split("@")[0]} for e, name in sorted(rows) if e in members and e != email
    ]})
