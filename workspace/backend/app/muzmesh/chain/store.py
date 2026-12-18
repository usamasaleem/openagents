# -*- coding: utf-8 -*-
"""The org chart, stored as the latest ``muzmesh.org.updated`` event."""
import time
import uuid

from sqlalchemy import func, select

from app.models import EventRecord

EVENT_TYPE = "muzmesh.org.updated"
TARGET = "workspace/org"


def load(db, workspace_id) -> dict:
    event = db.execute(select(EventRecord).where(
        EventRecord.network_id == str(workspace_id), EventRecord.target == TARGET, EventRecord.type == EVENT_TYPE,
    ).order_by(EventRecord.timestamp.desc(), EventRecord.id.desc()).limit(1)).scalar_one_or_none()
    return dict((event.payload or {}).get("units") or {}) if event else {}


def save(db, workspace_id, units: dict, actor: str) -> dict:
    latest = db.scalar(select(func.max(EventRecord.timestamp)).where(
        EventRecord.network_id == str(workspace_id), EventRecord.target == TARGET, EventRecord.type == EVENT_TYPE)) or 0
    db.add(EventRecord(
        id=str(uuid.uuid4()), network_id=str(workspace_id), type=EVENT_TYPE, source=actor, target=TARGET,
        visibility="workspace", payload={"units": units}, metadata_={"target_agents": ["__no_response__"]},
        timestamp=max(time.time_ns() // 1_000_000, latest + 1)))
    return units
