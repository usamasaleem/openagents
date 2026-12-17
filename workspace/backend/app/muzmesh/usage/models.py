# -*- coding: utf-8 -*-
"""Usage monitoring tables (Muzmesh extension). Registered on Base via app/muzmesh/models.py."""

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    String,
    CheckConstraint,
    BigInteger,
    Boolean,
    Column,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    PrimaryKeyConstraint,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import relationship

from app.database import Base
from app.models import _now, _uuid


# ---------------------------------------------------------------------------
# AI usage & model monitoring
# ---------------------------------------------------------------------------

class UsageAccount(Base):
    """One model-provider account surfaced in the Usage dashboard.

    An account is identified by provider + a one-way fingerprint derived on the
    device (CLI logins) or server (stored API keys). No credential, token or
    raw provider account id is stored here. Personal accounts default to
    ``private``; sharing is an explicit owner/admin action.
    """
    __tablename__ = "muzmesh_usage_accounts"

    id = Column(Text, primary_key=True, default=_uuid)
    workspace_id = Column(UUID(as_uuid=False), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False)
    provider = Column(Text, nullable=False)                 # claude_code | codex | opencode | openrouter | deepseek | custom
    auth_kind = Column(Text, nullable=False, default="unknown")  # subscription_cli | api_key | admin_api | unknown
    account_fingerprint = Column(Text, nullable=False)
    label = Column(Text, nullable=True)
    owner_email = Column(Text, nullable=True)
    model_access_id = Column(UUID(as_uuid=False), nullable=True)
    source = Column(Text, nullable=False, default="connector")   # connector | server
    scope = Column(Text, nullable=False, default="personal")     # personal | workspace
    visibility = Column(Text, nullable=False, default="private") # private | workspace | admins
    meta = Column(JSONB, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), default=_now, server_default=text("NOW()"))
    updated_at = Column(DateTime(timezone=True), default=_now, server_default=text("NOW()"))

    __table_args__ = (
        UniqueConstraint("workspace_id", "provider", "account_fingerprint", name="uq_muzmesh_usage_account_identity"),
        Index("idx_muzmesh_usage_accounts_workspace", "workspace_id"),
        Index("idx_muzmesh_usage_accounts_owner", "workspace_id", "owner_email"),
    )


class UsageProviderSnapshot(Base):
    """Latest provider-reported state of an account (windows, credits, health)."""
    __tablename__ = "muzmesh_usage_provider_snapshots"

    id = Column(Text, primary_key=True, default=_uuid)
    account_id = Column(Text, ForeignKey("muzmesh_usage_accounts.id", ondelete="CASCADE"), nullable=False, unique=True)
    payload = Column(JSONB, nullable=False, default=dict)
    observed_at = Column(DateTime(timezone=True), nullable=True)
    received_at = Column(DateTime(timezone=True), default=_now, server_default=text("NOW()"))
    source = Column(Text, nullable=False, default="connector")
    health_status = Column(Text, nullable=False, default="connected")  # connected | stale | rate_limited | auth_expired | unreachable | unavailable
    error_code = Column(Text, nullable=True)
    stale_after_seconds = Column(Integer, nullable=False, default=900)


class UsageSnapshotPoint(Base):
    """Append-only provider snapshot history for trends and reset detection."""
    __tablename__ = "muzmesh_usage_snapshot_points"

    id = Column(Text, primary_key=True, default=_uuid)
    account_id = Column(Text, ForeignKey("muzmesh_usage_accounts.id", ondelete="CASCADE"), nullable=False)
    payload = Column(JSONB, nullable=False, default=dict)
    observed_at = Column(DateTime(timezone=True), nullable=True)
    received_at = Column(DateTime(timezone=True), default=_now, server_default=text("NOW()"))

    __table_args__ = (
        Index("idx_muzmesh_usage_points_account_time", "account_id", "received_at"),
    )


class UsageActivityEvent(Base):
    """Additive locally-recorded activity (tokens, cost estimate, model, context).

    Never used as provider quota truth. Idempotent per
    (device_id, provider, source, external_event_id) so retries from the same
    device never double count; different devices contribute distinct events.
    """
    __tablename__ = "muzmesh_usage_activity_events"

    id = Column(Text, primary_key=True, default=_uuid)
    workspace_id = Column(UUID(as_uuid=False), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False)
    account_id = Column(Text, ForeignKey("muzmesh_usage_accounts.id", ondelete="SET NULL"), nullable=True)
    device_id = Column(Text, nullable=False, default="")
    provider = Column(Text, nullable=False)
    agent_name = Column(Text, nullable=True)
    project_key = Column(Text, nullable=True)
    project_label = Column(Text, nullable=True)
    session_id = Column(Text, nullable=True)
    external_event_id = Column(Text, nullable=False)
    model_id = Column(Text, nullable=True)
    model_reported = Column(Boolean, nullable=False, default=False)
    reasoning_effort_configured = Column(Text, nullable=True)
    reasoning_effort_effective = Column(Text, nullable=True)
    effort_source = Column(Text, nullable=True)
    input_tokens = Column(BigInteger, nullable=True)
    output_tokens = Column(BigInteger, nullable=True)
    cached_read_tokens = Column(BigInteger, nullable=True)
    cache_write_tokens = Column(BigInteger, nullable=True)
    reasoning_tokens = Column(BigInteger, nullable=True)
    context_window_size = Column(BigInteger, nullable=True)
    context_used_tokens = Column(BigInteger, nullable=True)
    context_used_percent = Column(Numeric(8, 3), nullable=True)
    duration_ms = Column(BigInteger, nullable=True)
    cost_amount_usd = Column(Numeric(14, 6), nullable=True)
    cost_kind = Column(Text, nullable=True)    # estimated | provider_reported | included
    cost_source = Column(Text, nullable=True)
    source = Column(Text, nullable=False)      # provider_stream | local_history | openagents_run
    occurred_at = Column(DateTime(timezone=True), nullable=False)
    received_at = Column(DateTime(timezone=True), default=_now, server_default=text("NOW()"))

    __table_args__ = (
        UniqueConstraint("device_id", "provider", "source", "external_event_id", name="uq_muzmesh_usage_event_dedupe"),
        Index("idx_muzmesh_usage_events_ws_time", "workspace_id", "occurred_at"),
        Index("idx_muzmesh_usage_events_agent_time", "workspace_id", "agent_name", "occurred_at"),
        Index("idx_muzmesh_usage_events_project", "workspace_id", "project_key"),
        Index("idx_muzmesh_usage_events_model", "workspace_id", "model_id"),
        Index("idx_muzmesh_usage_events_account", "account_id"),
    )


class UsageSyncState(Base):
    """Last sync attempt/outcome for an account/device/collector."""
    __tablename__ = "muzmesh_usage_sync_states"

    id = Column(Text, primary_key=True, default=_uuid)
    workspace_id = Column(UUID(as_uuid=False), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False)
    account_id = Column(Text, ForeignKey("muzmesh_usage_accounts.id", ondelete="CASCADE"), nullable=False)
    device_id = Column(Text, nullable=False, default="")
    collector = Column(Text, nullable=False, default="")
    last_attempt_at = Column(DateTime(timezone=True), nullable=True)
    last_success_at = Column(DateTime(timezone=True), nullable=True)
    last_error_code = Column(Text, nullable=True)
    backoff_until = Column(DateTime(timezone=True), nullable=True)
    next_poll_at = Column(DateTime(timezone=True), nullable=True)
    cursor = Column(JSONB, nullable=False, default=dict)
    updated_at = Column(DateTime(timezone=True), default=_now, server_default=text("NOW()"))

    __table_args__ = (
        UniqueConstraint("account_id", "device_id", "collector", name="uq_muzmesh_usage_sync_identity"),
    )


class UsageAlertState(Base):
    """Edge-trigger state so a threshold fires once per window crossing."""
    __tablename__ = "muzmesh_usage_alert_states"

    id = Column(Text, primary_key=True, default=_uuid)
    workspace_id = Column(UUID(as_uuid=False), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False)
    account_id = Column(Text, ForeignKey("muzmesh_usage_accounts.id", ondelete="CASCADE"), nullable=False)
    alert_key = Column(Text, nullable=False)
    alert_type = Column(Text, nullable=False)
    window_key = Column(Text, nullable=True)
    threshold = Column(Numeric(8, 3), nullable=True)
    reset_at = Column(BigInteger, nullable=True)
    fired_at = Column(DateTime(timezone=True), nullable=True)
    cooldown_until = Column(DateTime(timezone=True), nullable=True)
    details = Column(JSONB, nullable=False, default=dict)

    __table_args__ = (
        UniqueConstraint("account_id", "alert_key", name="uq_muzmesh_usage_alert_key"),
    )


class UsageNotificationPrefs(Base):
    """Per-person usage notification preferences in a workspace."""
    __tablename__ = "muzmesh_usage_notification_prefs"

    workspace_id = Column(UUID(as_uuid=False), ForeignKey("workspaces.id", ondelete="CASCADE"), primary_key=True)
    user_email = Column(Text, primary_key=True)
    prefs = Column(JSONB, nullable=False, default=dict)
    updated_at = Column(DateTime(timezone=True), default=_now, server_default=text("NOW()"))
