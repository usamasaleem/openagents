# -*- coding: utf-8 -*-
"""The departments and chain of command, stored as the latest ``muzmesh.org.updated`` event.

Every save is a new event, so the history stays. Unit order is department order;
each unit's ``team`` is its members (alignment D2: departments live on the server)."""
import time
import uuid

from sqlalchemy import func, select

from app.models import EventRecord

EVENT_TYPE = "muzmesh.org.updated"
TARGET = "workspace/org"


def _latest(db, workspace_id):
    return db.execute(select(EventRecord).where(
        EventRecord.network_id == str(workspace_id), EventRecord.target == TARGET, EventRecord.type == EVENT_TYPE,
    ).order_by(EventRecord.timestamp.desc(), EventRecord.id.desc()).limit(1)).scalar_one_or_none()


def load(db, workspace_id) -> dict:
    event = _latest(db, workspace_id)
    return dict((event.payload or {}).get("units") or {}) if event else {}


def revision(db, workspace_id) -> int:
    """The saved version: the latest record's timestamp, 0 before the first save."""
    event = _latest(db, workspace_id)
    return int(event.timestamp) if event else 0


def save(db, workspace_id, units: dict, actor: str) -> int:
    """Append a new version; returns its revision. Unit order is department order."""
    latest = db.scalar(select(func.max(EventRecord.timestamp)).where(
        EventRecord.network_id == str(workspace_id), EventRecord.target == TARGET, EventRecord.type == EVENT_TYPE)) or 0
    stamp = max(time.time_ns() // 1_000_000, latest + 1)
    db.add(EventRecord(
        id=str(uuid.uuid4()), network_id=str(workspace_id), type=EVENT_TYPE, source=actor, target=TARGET,
        visibility="workspace", payload={"units": units}, metadata_={"target_agents": ["__no_response__"]},
        timestamp=stamp))
    return stamp
