"""Phase 7 business operations: sales, design and marketing pipelines plus a
management report. Every record belongs to a team project, so project
membership (Phase 5) decides who reads and writes it. Nothing here sends
anything outside the workspace: outreach, posts and proposals stay drafts that
people send themselves."""
from copy import deepcopy
from datetime import date, datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import delete, select, update

from app.access import role_at_least
from app.database import get_db
from app.models import Channel
from app.response import success_response
from app.services.access_model import can_view_channel, workspace_human_role
from app.muzmesh.team.models import TeamProject
from app.muzmesh.team.router import person, writer
from .models import BusinessRecord

router = APIRouter(prefix="/v1/muzmesh/business", tags=["Business"])

# Stages in order. Moving a record past "review" needs the project owner's
# approval; "lost" is the only later stage a member may set directly.
MODULES = {
    "sales": ["lead", "research", "draft", "review", "contacted", "proposal", "won", "lost"],
    "design": ["brief", "exploring", "review", "approved", "delivered"],
    "marketing": ["idea", "drafting", "review", "scheduled", "published"],
}
CLOSED = {"won", "lost", "delivered", "published"}
UNGATED = {"lost"}


def gated(module: str, stage: str) -> bool:
    stages = MODULES[module]
    return stage not in UNGATED and stages.index(stage) > stages.index("review")


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def memberships(db, ctx) -> dict[str, tuple[TeamProject, str]]:
    """Projects the viewer belongs to, with their effective role there."""
    editable = role_at_least(ctx.role, "member")
    out = {}
    for row in db.scalars(select(TeamProject).where(TeamProject.workspace_id == ctx.wid).order_by(TeamProject.name)):
        role = row.state["roles"].get(ctx.viewer.email)
        if role:
            out[row.id] = (row, role if editable else "viewer")
    return out


def visible_threads(db, ctx, names: list[str]) -> list[dict]:
    if not names:
        return []
    rows = db.scalars(select(Channel).where(Channel.workspace_id == ctx.wid, Channel.name.in_(names),
                                            Channel.status == "active"))
    found = {c.name: c for c in rows if can_view_channel(db, ctx.wid, ctx.viewer, c)}
    return [dict(name=n, title=found[n].title or n) for n in names if n in found]


def serialize(db, ctx, rec: BusinessRecord, role: str) -> dict:
    data = rec.data
    return dict(id=rec.id, project=rec.project_id, module=rec.module, title=rec.title, stage=rec.stage,
                assignee=rec.assignee, due=rec.due, createdBy=rec.created_by, revision=rec.revision,
                details=data.get("details", ""), links=data.get("links", []),
                feedback=data.get("feedback", []), history=data.get("history", []),
                threads=visible_threads(db, ctx, data.get("threads", [])), role=role)


def check_assignee(db, ctx, project: TeamProject, email: str | None):
    if not email:
        return None
    email = email.strip().lower()
    if project.state["roles"].get(email) not in ("owner", "member") or not role_at_least(
            workspace_human_role(db, ctx.workspace, email), "member"):
        raise HTTPException(422)
    return email


def check_due(value: str | None):
    if not value:
        return None
    try:
        return date.fromisoformat(value).isoformat()
    except ValueError:
        raise HTTPException(422)


def check_links(links: list[str]) -> list[str]:
    clean = [link.strip() for link in links if link.strip()]
    if len(clean) > 10 or any(len(link) > 500 or not link.startswith(("https://", "http://")) for link in clean):
        raise HTTPException(422)
    return clean


@router.get("")
def overview(ctx=Depends(person), db=Depends(get_db)):
    member = memberships(db, ctx)
    records = []
    if member:
        rows = db.scalars(select(BusinessRecord).where(BusinessRecord.workspace_id == ctx.wid,
                                                       BusinessRecord.project_id.in_(member))
                          .order_by(BusinessRecord.title))
        records = [serialize(db, ctx, r, member[r.project_id][1]) for r in rows]
    projects = [dict(id=key, name=row.name, role=role, owner=row.owner,
                     people=[e for e, r in row.state["roles"].items() if r in ("owner", "member")])
                for key, (row, role) in member.items()]
    return success_response(dict(modules=MODULES, closed=sorted(CLOSED), projects=projects,
                                 records=records, email=ctx.viewer.email))


class NewRecord(BaseModel):
    project: str
    module: Literal["sales", "design", "marketing"]
    title: str = Field(min_length=1, max_length=200)
    assignee: str | None = Field(default=None, max_length=320)
    due: str | None = Field(default=None, max_length=10)
    details: str = Field(default="", max_length=20000)


@router.post("")
def create(body: NewRecord, ctx=Depends(person), db=Depends(get_db)):
    writer(ctx)
    member = memberships(db, ctx)
    if body.project not in member:
        raise HTTPException(404)
    project, role = member[body.project]
    if role == "viewer" or not body.title.strip():
        raise HTTPException(403 if role == "viewer" else 422)
    actor = ctx.viewer.email
    rec = BusinessRecord(workspace_id=ctx.wid, project_id=project.id, module=body.module,
                         title=body.title.strip(), stage=MODULES[body.module][0],
                         assignee=check_assignee(db, ctx, project, body.assignee), due=check_due(body.due),
                         created_by=actor, revision=1,
                         data=dict(details=body.details, links=[], feedback=[], threads=[],
                                   history=[dict(actor=actor, action="create", at=now())]))
    db.add(rec)
    db.flush()
    key = rec.id
    db.commit()
    return success_response({"id": key})


class Change(BaseModel):
    revision: int
    action: Literal["edit", "stage", "feedback", "link", "unlink"]
    title: str | None = Field(default=None, max_length=200)
    assignee: str | None = Field(default=None, max_length=320)
    due: str | None = Field(default=None, max_length=10)
    details: str | None = Field(default=None, max_length=20000)
    links: list[str] | None = Field(default=None, max_length=10)
    value: str = Field(default="", max_length=4000)


def load(db, ctx, key: str):
    member = memberships(db, ctx)
    rec = db.scalar(select(BusinessRecord).where(BusinessRecord.id == key, BusinessRecord.workspace_id == ctx.wid))
    if not rec or rec.project_id not in member:
        raise HTTPException(404)
    project, role = member[rec.project_id]
    if role == "viewer":
        raise HTTPException(403)
    return rec, project


@router.patch("/{key}")
def change(key: str, body: Change, ctx=Depends(person), db=Depends(get_db)):
    writer(ctx)
    rec, project = load(db, ctx, key)
    if rec.revision != body.revision:
        raise HTTPException(409)
    actor = ctx.viewer.email
    values: dict = {}
    data = deepcopy(rec.data)
    entry = dict(actor=actor, action=body.action, at=now())
    if body.action == "edit":
        if body.title is not None:
            if not body.title.strip():
                raise HTTPException(422)
            values["title"] = body.title.strip()
        if body.assignee is not None:
            values["assignee"] = check_assignee(db, ctx, project, body.assignee)
        if body.due is not None:
            values["due"] = check_due(body.due)
        if body.details is not None:
            data["details"] = body.details
        if body.links is not None:
            data["links"] = check_links(body.links)
    elif body.action == "stage":
        stage = body.value
        if stage not in MODULES[rec.module] or stage == rec.stage:
            raise HTTPException(422)
        # Approval: only the project owner moves work past review.
        if gated(rec.module, stage) and not gated(rec.module, rec.stage) and actor != project.owner:
            raise HTTPException(403)
        values["stage"] = stage
        entry["stage"] = stage
    elif body.action == "feedback":
        text = body.value.strip()
        if not text:
            raise HTTPException(422)
        data["feedback"] = [*data.get("feedback", []), dict(by=actor, at=entry["at"], text=text)][-100:]
    else:
        name = body.value.strip()
        threads = data.get("threads", [])
        if body.action == "link":
            channel = db.scalar(select(Channel).where(Channel.workspace_id == ctx.wid, Channel.name == name,
                                                      Channel.status == "active"))
            if not channel or not can_view_channel(db, ctx.wid, ctx.viewer, channel):
                raise HTTPException(404)
            if name not in threads:
                threads = [*threads, name][-20:]
        else:
            threads = [t for t in threads if t != name]
        data["threads"] = threads
    data["history"] = [entry, *data.get("history", [])[:19]]
    result = db.execute(update(BusinessRecord).where(BusinessRecord.id == key, BusinessRecord.revision == body.revision)
                        .values(**values, data=data, revision=body.revision + 1))
    if result.rowcount != 1:
        raise HTTPException(409)
    db.commit()
    return success_response({"revision": body.revision + 1})


@router.delete("/{key}")
def remove(key: str, revision: int, ctx=Depends(person), db=Depends(get_db)):
    writer(ctx)
    rec, project = load(db, ctx, key)
    if ctx.viewer.email != project.owner:
        raise HTTPException(403)
    result = db.execute(delete(BusinessRecord).where(BusinessRecord.id == key, BusinessRecord.revision == revision))
    if result.rowcount != 1:
        raise HTTPException(409)
    db.commit()
    return success_response({"deleted": key})


@router.get("/report")
def report(ctx=Depends(person), db=Depends(get_db)):
    """Management view over the viewer's own projects only. Admins get no extra reach."""
    email = ctx.viewer.email
    member = memberships(db, ctx)
    today = date.today().isoformat()
    projects, people, approvals, overdue, activity = [], {}, [], [], []
    rows = db.scalars(select(BusinessRecord).where(BusinessRecord.workspace_id == ctx.wid,
                                                   BusinessRecord.project_id.in_(member))).all() if member else []
    for key, (project, _role) in member.items():
        mine = [r for r in rows if r.project_id == key]
        stages: dict = {}
        for r in mine:
            stages.setdefault(r.module, {}).setdefault(r.stage, 0)
            stages[r.module][r.stage] += 1
        tasks = project.state.get("tasks", [])
        projects.append(dict(id=key, name=project.name, stages=stages,
                             tasks={s: sum(1 for t in tasks if t["stage"] == s) for s in ("todo", "review", "done")}))
        for t in tasks:
            if t["stage"] != "done":
                people[t["assignee"]] = people.get(t["assignee"], 0) + 1
            if t["stage"] == "review" and project.owner == email:
                approvals.append(dict(kind="task", project=project.name, title=t["title"], by=t["assignee"]))
        for a in project.state.get("activity", [])[:10]:
            activity.append(dict(project=project.name, actor=a["actor"], action=a["action"], at=a["at"], title=""))
        for r in mine:
            if r.stage not in CLOSED:
                if r.assignee:
                    people[r.assignee] = people.get(r.assignee, 0) + 1
                if r.due and r.due < today:
                    overdue.append(dict(id=r.id, project=project.name, module=r.module, title=r.title,
                                        due=r.due, assignee=r.assignee))
            if r.stage == "review" and project.owner == email:
                approvals.append(dict(kind=r.module, id=r.id, project=project.name, title=r.title, by=r.assignee))
            for h in r.data.get("history", [])[:5]:
                activity.append(dict(project=project.name, actor=h["actor"], action=h["action"], at=h["at"],
                                     title=r.title, stage=h.get("stage")))
    activity.sort(key=lambda a: a["at"], reverse=True)
    return success_response(dict(projects=projects, allocation=dict(sorted(people.items())),
                                 approvals=approvals, overdue=sorted(overdue, key=lambda o: o["due"]),
                                 activity=activity[:30]))
