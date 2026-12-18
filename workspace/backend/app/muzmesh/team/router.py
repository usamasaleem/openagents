"""Shared projects organize threads without granting access to their contents."""
from copy import deepcopy
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select, update

from app.access import role_at_least
from app.database import get_db
from app.models import Channel
from app.response import success_response
from app.routers.sharing import _load
from app.services.access_model import can_view_channel, workspace_human_role
from app.services.personal_assistant import is_personal_channel
from .models import TeamProject
from .workflow import WorkChange, apply, begin, release_assignments

router = APIRouter(prefix="/v1/muzmesh/team", tags=["Team"])


def person(network: str, authorization: str | None = Header(None), db=Depends(get_db)):
    # Never fall back to machine privileges, including dual-header clients.
    ctx, err = _load(db, network, None, authorization)
    if err or ctx.viewer.kind != "human" or not ctx.viewer.email or not role_at_least(ctx.role, "viewer"):
        raise HTTPException(403)
    return ctx


def writer(ctx):
    if not role_at_least(ctx.role, "member"):
        raise HTTPException(403)


def channels(db, ctx):
    rows = db.scalars(select(Channel).where(
        Channel.workspace_id == ctx.wid, Channel.status == "active",
        Channel.service_id.is_(None), Channel.visibility == "public"))
    return {str(c.id): {"name": c.name, "title": c.title or c.name}
            for c in rows if not c.name.startswith("dm:") and can_view_channel(db, ctx.wid, ctx.viewer, c) and not is_personal_channel(db, c)}


@router.get("")
def overview(ctx=Depends(person), db=Depends(get_db)):
    email = ctx.viewer.email
    editable = role_at_least(ctx.role, "member")
    available = channels(db, ctx)
    projects = []
    for row in db.scalars(select(TeamProject).where(TeamProject.workspace_id == ctx.wid).order_by(TeamProject.name)):
        state = row.state
        role = state["roles"].get(email)
        if not role:
            continue
        projects.append({**state, "id": row.id, "name": row.name, "revision": row.revision,
                         "role": role if editable else "viewer",
                         "threads": [key for key in state["threads"] if key in available]})
    return success_response(dict(projects=projects, channels=available, email=email, editable=editable))


class Name(BaseModel):
    brief: str | None = Field(default=None, max_length=4000)
    name: str = Field(min_length=1, max_length=100)


@router.post("")
def create(body: Name, ctx=Depends(person), db=Depends(get_db)):
    writer(ctx)
    if not body.name.strip():
        raise HTTPException(422)
    email = ctx.viewer.email
    row = TeamProject(workspace_id=ctx.wid, name=body.name.strip(), owner=email, revision=1,
                      state=dict(roles={email: "owner"}, notes="", tasks=[], threads=[], activity=[]))
    if body.brief is not None:
        row.state["work"] = begin(body.brief, email)
    db.add(row)
    db.flush()
    key = row.id
    db.commit()
    return success_response({"id": key})


class Change(BaseModel):
    revision: int
    action: Literal["access", "notes", "task", "advance", "link", "unlink", "work"]
    work: WorkChange | None = None
    value: str = Field(default="", max_length=20000)
    email: str = Field(default="", max_length=320)


@router.patch("/{key}")
def change(key: str, body: Change, ctx=Depends(person), db=Depends(get_db)):
    writer(ctx)
    actor = ctx.viewer.email
    row = db.scalar(select(TeamProject).where(TeamProject.id == key, TeamProject.workspace_id == ctx.wid))
    if not row or actor not in row.state["roles"]:
        raise HTTPException(404)
    state = deepcopy(row.state)
    roles = state["roles"]
    if roles[actor] == "viewer":
        raise HTTPException(403)
    if row.revision != body.revision:
        raise HTTPException(409)
    action, value, email = body.action, body.value.strip(), body.email.strip().lower()
    if action == "work":
        if not body.work:
            raise HTTPException(422)

        def eligible_member(address):
            return roles.get(address) in ("owner", "member") and role_at_least(
                workspace_human_role(db, ctx.workspace, address), "member")

        apply(state, body.work, actor, row.owner, eligible_member)
    elif action == "access":
        if actor != row.owner or email == row.owner:
            raise HTTPException(403)
        if value == "remove":
            roles.pop(email, None)
        else:
            minimum = "member" if value == "member" else "viewer"
            if value not in ("member", "viewer") or not role_at_least(
                    workspace_human_role(db, ctx.workspace, email), minimum):
                raise HTTPException(422)
            roles[email] = value
        if value in ("remove", "viewer"):
            release_assignments(state, email, row.owner)
    elif action == "notes":
        state["notes"] = body.value
    elif action == "task":
        if not value or len(value) > 250 or email not in roles or roles[email] == "viewer" or not role_at_least(
                workspace_human_role(db, ctx.workspace, email), "member"):
            raise HTTPException(422)
        state["tasks"].append(dict(title=value, assignee=email, stage="todo"))
    elif action == "advance":
        if not value.isascii() or not value.isdigit() or len(value) > 9 or int(value) >= len(state["tasks"]):
            raise HTTPException(422)
        task = state["tasks"][int(value)]
        if task["stage"] == "todo" and actor == task["assignee"]:
            task["stage"] = "review"
        elif task["stage"] == "review" and actor == row.owner:
            task["stage"] = "done"
        else:
            raise HTTPException(403)
    else:
        if actor != row.owner:
            raise HTTPException(403)
        if value not in channels(db, ctx):
            raise HTTPException(404)
        links = state["threads"]
        if action == "link" and value not in links:
            links.append(value)
        elif action == "unlink" and value in links:
            links.remove(value)
    state["activity"] = [dict(actor=actor, action=action, at=datetime.now(timezone.utc).isoformat()),
                         *state["activity"][:49]]
    result = db.execute(update(TeamProject).where(TeamProject.id == key, TeamProject.revision == body.revision,
                                                TeamProject.workspace_id == ctx.wid)
                        .values(state=state, revision=body.revision + 1))
    if result.rowcount != 1:
        raise HTTPException(409)
    db.commit()
    return success_response({"revision": body.revision + 1})


def eligible(db, ctx, ch):
    from app.services.access_model import can_manage_thread_settings
    return (ch.owner_email == ctx.viewer.email and ch.visibility == "private" and ch.status == "active"
            and not ch.service_id and not ch.resume_from and (ch.created_by or "").startswith("human:")
            and not ch.name.startswith(("dm:", "task:", "routine:", "routines:", "issue-work-"))
            and not is_personal_channel(db, ch) and can_manage_thread_settings(db, ctx.viewer, ch)
            and can_view_channel(db, ctx.wid, ctx.viewer, ch))


def preview(ch):
    return dict(id=str(ch.id), name=ch.name, title=ch.title or ch.name, last=ch.last_event_at)


@router.get("/sharing")
def candidates(ctx=Depends(person), db=Depends(get_db)):
    writer(ctx)
    rows = db.scalars(select(Channel).where(Channel.workspace_id == ctx.wid, Channel.visibility == "private",
                                            Channel.owner_email == ctx.viewer.email).order_by(Channel.name))
    return success_response([preview(ch) for ch in rows if eligible(db, ctx, ch)])


class Selection(BaseModel):
    id: str
    name: str
    title: str
    last: int | None


class Publication(BaseModel):
    audience: Literal["workspace"]
    confirm: Literal[True]
    threads: list[Selection] = Field(min_length=1, max_length=50)


@router.post("/sharing")
def publish(body: Publication, ctx=Depends(person), db=Depends(get_db)):
    writer(ctx)
    from uuid import UUID
    try:
        selected = {str(UUID(item.id)): item.model_dump() for item in body.threads}
    except ValueError:
        raise HTTPException(422)
    rows = db.scalars(select(Channel).where(Channel.workspace_id == ctx.wid, Channel.id.in_(selected))
                      .order_by(Channel.id).with_for_update(of=Channel)).all()
    if len(rows) != len(body.threads) or any(
            not eligible(db, ctx, ch) or selected[str(ch.id)] != preview(ch) for ch in rows):
        raise HTTPException(409)
    for ch in rows:
        ch.visibility = "public"
    db.commit()
    return success_response({"shared": len(rows)})
