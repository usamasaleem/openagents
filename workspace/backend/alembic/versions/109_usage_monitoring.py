"""AI usage & model monitoring — accounts, snapshots, activity, sync, alerts, prefs."""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB, UUID

# New tables only; old application versions ignore them.
deployment_backward_compatible = True
revision = "109"
down_revision = "108"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "usage_accounts",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("workspace_id", UUID(as_uuid=False), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("provider", sa.Text(), nullable=False),
        sa.Column("auth_kind", sa.Text(), nullable=False, server_default="unknown"),
        sa.Column("account_fingerprint", sa.Text(), nullable=False),
        sa.Column("label", sa.Text(), nullable=True),
        sa.Column("owner_email", sa.Text(), nullable=True),
        sa.Column("model_access_id", UUID(as_uuid=False), nullable=True),
        sa.Column("source", sa.Text(), nullable=False, server_default="connector"),
        sa.Column("scope", sa.Text(), nullable=False, server_default="personal"),
        sa.Column("visibility", sa.Text(), nullable=False, server_default="private"),
        sa.Column("meta", JSONB(), nullable=False, server_default=sa.text("'{}'")),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("NOW()")),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("NOW()")),
        sa.UniqueConstraint("workspace_id", "provider", "account_fingerprint", name="uq_usage_account_identity"),
    )
    op.create_index("idx_usage_accounts_workspace", "usage_accounts", ["workspace_id"])
    op.create_index("idx_usage_accounts_owner", "usage_accounts", ["workspace_id", "owner_email"])

    op.create_table(
        "usage_provider_snapshots",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("account_id", sa.Text(), sa.ForeignKey("usage_accounts.id", ondelete="CASCADE"), nullable=False, unique=True),
        sa.Column("payload", JSONB(), nullable=False, server_default=sa.text("'{}'")),
        sa.Column("observed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("received_at", sa.DateTime(timezone=True), server_default=sa.text("NOW()")),
        sa.Column("source", sa.Text(), nullable=False, server_default="connector"),
        sa.Column("health_status", sa.Text(), nullable=False, server_default="connected"),
        sa.Column("error_code", sa.Text(), nullable=True),
        sa.Column("stale_after_seconds", sa.Integer(), nullable=False, server_default="900"),
    )

    op.create_table(
        "usage_snapshot_points",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("account_id", sa.Text(), sa.ForeignKey("usage_accounts.id", ondelete="CASCADE"), nullable=False),
        sa.Column("payload", JSONB(), nullable=False, server_default=sa.text("'{}'")),
        sa.Column("observed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("received_at", sa.DateTime(timezone=True), server_default=sa.text("NOW()")),
    )
    op.create_index("idx_usage_points_account_time", "usage_snapshot_points", ["account_id", "received_at"])

    op.create_table(
        "usage_activity_events",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("workspace_id", UUID(as_uuid=False), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("account_id", sa.Text(), sa.ForeignKey("usage_accounts.id", ondelete="SET NULL"), nullable=True),
        sa.Column("device_id", sa.Text(), nullable=False, server_default=""),
        sa.Column("provider", sa.Text(), nullable=False),
        sa.Column("agent_name", sa.Text(), nullable=True),
        sa.Column("project_key", sa.Text(), nullable=True),
        sa.Column("project_label", sa.Text(), nullable=True),
        sa.Column("session_id", sa.Text(), nullable=True),
        sa.Column("external_event_id", sa.Text(), nullable=False),
        sa.Column("model_id", sa.Text(), nullable=True),
        sa.Column("model_reported", sa.Boolean(), nullable=False, server_default=sa.text("FALSE")),
        sa.Column("reasoning_effort_configured", sa.Text(), nullable=True),
        sa.Column("reasoning_effort_effective", sa.Text(), nullable=True),
        sa.Column("effort_source", sa.Text(), nullable=True),
        sa.Column("input_tokens", sa.BigInteger(), nullable=True),
        sa.Column("output_tokens", sa.BigInteger(), nullable=True),
        sa.Column("cached_read_tokens", sa.BigInteger(), nullable=True),
        sa.Column("cache_write_tokens", sa.BigInteger(), nullable=True),
        sa.Column("reasoning_tokens", sa.BigInteger(), nullable=True),
        sa.Column("context_window_size", sa.BigInteger(), nullable=True),
        sa.Column("context_used_tokens", sa.BigInteger(), nullable=True),
        sa.Column("context_used_percent", sa.Numeric(8, 3), nullable=True),
        sa.Column("duration_ms", sa.BigInteger(), nullable=True),
        sa.Column("cost_amount_usd", sa.Numeric(14, 6), nullable=True),
        sa.Column("cost_kind", sa.Text(), nullable=True),
        sa.Column("cost_source", sa.Text(), nullable=True),
        sa.Column("source", sa.Text(), nullable=False),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("received_at", sa.DateTime(timezone=True), server_default=sa.text("NOW()")),
        sa.UniqueConstraint("device_id", "provider", "source", "external_event_id", name="uq_usage_event_dedupe"),
    )
    op.create_index("idx_usage_events_ws_time", "usage_activity_events", ["workspace_id", "occurred_at"])
    op.create_index("idx_usage_events_agent_time", "usage_activity_events", ["workspace_id", "agent_name", "occurred_at"])
    op.create_index("idx_usage_events_project", "usage_activity_events", ["workspace_id", "project_key"])
    op.create_index("idx_usage_events_model", "usage_activity_events", ["workspace_id", "model_id"])
    op.create_index("idx_usage_events_account", "usage_activity_events", ["account_id"])

    op.create_table(
        "usage_sync_states",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("workspace_id", UUID(as_uuid=False), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("account_id", sa.Text(), sa.ForeignKey("usage_accounts.id", ondelete="CASCADE"), nullable=False),
        sa.Column("device_id", sa.Text(), nullable=False, server_default=""),
        sa.Column("collector", sa.Text(), nullable=False, server_default=""),
        sa.Column("last_attempt_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_success_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_error_code", sa.Text(), nullable=True),
        sa.Column("backoff_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("next_poll_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("cursor", JSONB(), nullable=False, server_default=sa.text("'{}'")),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("NOW()")),
        sa.UniqueConstraint("account_id", "device_id", "collector", name="uq_usage_sync_identity"),
    )

    op.create_table(
        "usage_alert_states",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("workspace_id", UUID(as_uuid=False), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("account_id", sa.Text(), sa.ForeignKey("usage_accounts.id", ondelete="CASCADE"), nullable=False),
        sa.Column("alert_key", sa.Text(), nullable=False),
        sa.Column("alert_type", sa.Text(), nullable=False),
        sa.Column("window_key", sa.Text(), nullable=True),
        sa.Column("threshold", sa.Numeric(8, 3), nullable=True),
        sa.Column("reset_at", sa.BigInteger(), nullable=True),
        sa.Column("fired_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("cooldown_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("details", JSONB(), nullable=False, server_default=sa.text("'{}'")),
        sa.UniqueConstraint("account_id", "alert_key", name="uq_usage_alert_key"),
    )

    op.create_table(
        "usage_notification_prefs",
        sa.Column("workspace_id", UUID(as_uuid=False), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("user_email", sa.Text(), primary_key=True),
        sa.Column("prefs", JSONB(), nullable=False, server_default=sa.text("'{}'")),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("NOW()")),
    )


def downgrade():
    op.drop_table("usage_notification_prefs")
    op.drop_table("usage_alert_states")
    op.drop_table("usage_sync_states")
    for idx in ("idx_usage_events_account", "idx_usage_events_model", "idx_usage_events_project",
                "idx_usage_events_agent_time", "idx_usage_events_ws_time"):
        op.drop_index(idx, table_name="usage_activity_events")
    op.drop_table("usage_activity_events")
    op.drop_index("idx_usage_points_account_time", table_name="usage_snapshot_points")
    op.drop_table("usage_snapshot_points")
    op.drop_table("usage_provider_snapshots")
    op.drop_index("idx_usage_accounts_owner", table_name="usage_accounts")
    op.drop_index("idx_usage_accounts_workspace", table_name="usage_accounts")
    op.drop_table("usage_accounts")
