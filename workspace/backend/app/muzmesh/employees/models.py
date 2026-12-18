"""AI employees: the human-set policy an agent's background work runs under."""
from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Index, Integer, Text, text
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base


class AgentDuty(Base):
    """One agent's job description and limits. Only people edit it; agents only read it."""
    __tablename__ = "muzmesh_agent_duties"
    id = Column(Text, primary_key=True)
    workspace_id = Column(UUID(as_uuid=False), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False)
    agent_name = Column(Text, nullable=False)
    responsibilities = Column(Text, nullable=True)
    paused = Column(Boolean, nullable=False, server_default=text("false"), default=False)
    quiet_start = Column(Integer, nullable=True)   # hour 0-23, local to `timezone`
    quiet_end = Column(Integer, nullable=True)     # hour 0-23; start > end wraps midnight
    timezone = Column(Text, nullable=False, server_default=text("'UTC'"), default="UTC")
    daily_run_limit = Column(Integer, nullable=True)   # background runs per day; null = no limit
    allowed_targets = Column(JSONB, nullable=False, server_default=text("'[\"personal\"]'"), default=lambda: ["personal"])
    escalate_to = Column(Text, nullable=True)      # email told when work can't run
    updated_by = Column(Text, nullable=True)
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=text("CURRENT_TIMESTAMP"))

    __table_args__ = (Index("uq_muzmesh_agent_duty", "workspace_id", "agent_name", unique=True),)


class WorkspaceStop(Base):
    """The global stop switch: while `stopped`, no background run starts in the workspace."""
    __tablename__ = "muzmesh_workspace_stop"
    workspace_id = Column(UUID(as_uuid=False), ForeignKey("workspaces.id", ondelete="CASCADE"), primary_key=True)
    stopped = Column(Boolean, nullable=False, server_default=text("false"), default=False)
    stopped_by = Column(Text, nullable=True)
    reason = Column(Text, nullable=True)
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=text("CURRENT_TIMESTAMP"))


class RoutineSkip(Base):
    """A scheduled run that did not start, and why, so it shows in run history."""
    __tablename__ = "muzmesh_routine_skips"
    id = Column(Text, primary_key=True)
    workspace_id = Column(UUID(as_uuid=False), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False)
    routine_id = Column(Text, nullable=False)
    agent_name = Column(Text, nullable=False)
    reason = Column(Text, nullable=False)    # stopped | paused | quiet_hours | budget | device_offline | ...
    message = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=text("CURRENT_TIMESTAMP"))

    __table_args__ = (Index("idx_muzmesh_routine_skips_routine", "routine_id", "created_at"),)
