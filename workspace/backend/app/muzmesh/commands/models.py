# -*- coding: utf-8 -*-
"""Command audit table (Muzmesh extension). Registered on Base via app/muzmesh/models.py."""

import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Index, Text, text
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base


def _uuid() -> str:
    return str(uuid.uuid4())


def _now() -> datetime:
    return datetime.now(timezone.utc)


class CommandAudit(Base):
    """One row per attempt to run a slash command, allowed or refused.

    Arguments are stored truncated, never the agent's reply. ``outcome`` is filled in
    when the agent's answer is read (ok / error / unsupported / busy), and stays NULL
    while the command is pending or was refused.
    """
    __tablename__ = "muzmesh_command_audit"

    id = Column(Text, primary_key=True, default=_uuid)
    workspace_id = Column(UUID(as_uuid=False), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False)
    agent_name = Column(Text, nullable=False)
    channel = Column(Text, nullable=True)
    request_id = Column(Text, nullable=True)
    command = Column(Text, nullable=False)
    args = Column(Text, nullable=True)
    actor_email = Column(Text, nullable=True)
    actor_role = Column(Text, nullable=True)
    decision = Column(Text, nullable=False)        # allowed | denied
    reason = Column(Text, nullable=True)
    destructive = Column(Boolean, nullable=False, default=False, server_default=text("false"))
    confirmed = Column(Boolean, nullable=False, default=False, server_default=text("false"))
    outcome = Column(Text, nullable=True)
    outcome_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=_now, server_default=text("NOW()"))

    __table_args__ = (
        Index("idx_muzmesh_cmd_audit_ws_time", "workspace_id", "created_at"),
        Index("idx_muzmesh_cmd_audit_request", "workspace_id", "request_id"),
    )
