"""Activate the exact routine plan a signed-in person reviewed."""

from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import select

from app.models import RoutineRecord, WorkspaceMember
from app.routers.routines import _compute_next_fires_at, _get_or_create_routine_channel

RECEIPTS = "muzmeshRoutineApprovals"


class RoutineDraft(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=140)]
    agent: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
    hour: Annotated[int, Field(ge=0, le=23)]
    minute: Annotated[int, Field(ge=0, le=59)]
    days: Annotated[list[Annotated[int, Field(ge=0, le=6)]], Field(min_length=1, max_length=7)]


def with_approval(rec, settings):
    receipt = (settings or {}).get(RECEIPTS, {}).get(rec["id"])
    return {**rec, **receipt} if receipt else rec


def activate(db, workspace, rec, principal):
    from app.services.access_model import can_start_agent_thread
    from app.services.personal_assistant import require_group_agent

    drafts = [RoutineDraft.model_validate(d) for d in rec["routines"]]
    agents = {d.agent for d in drafts}
    members = list(db.scalars(select(WorkspaceMember).where(
        WorkspaceMember.workspace_id == workspace.id,
        WorkspaceMember.agent_name.in_(agents),
    )))
    if {member.agent_name for member in members} != agents:
        return None, "Every routine needs an agent in this workspace"
    for member in members:
        if not can_start_agent_thread(db, workspace.id, principal, member):
            return None, "You do not have access to schedule every agent in this plan"
        require_group_agent(db, workspace.id, member.agent_name)

    records = []
    for draft in drafts:
        days = sorted(set(draft.days))
        channel = _get_or_create_routine_channel(db, workspace, draft.agent)
        record = RoutineRecord(
            workspace_id=workspace.id, channel_name=channel.name, created_by=draft.agent,
            name=draft.name, message=draft.message, context=draft.message,
            schedule_hour=draft.hour, schedule_minute=draft.minute, schedule_days=days,
            next_fires_at=_compute_next_fires_at(draft.hour, draft.minute, days),
        )
        db.add(record)
        records.append(record)
    db.flush()
    receipt = {"status": "approved", "decidedBy": principal.email, "routineIds": [r.id for r in records]}
    settings = workspace.settings or {}
    workspace.settings = {**settings, RECEIPTS: {**settings.get(RECEIPTS, {}), rec["id"]: receipt}}
    db.commit()
    return {**rec, **receipt}, ""
