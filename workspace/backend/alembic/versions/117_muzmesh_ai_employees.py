"""AI employees: agent duties, the workspace stop switch and skipped-run history (Muzmesh)."""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB, UUID

deployment_backward_compatible = True
revision = "117"
down_revision = "116"
branch_labels = depends_on = None


def upgrade():
    ws = lambda: sa.Column("workspace_id", UUID(as_uuid=False), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False)
    op.create_table(
        "muzmesh_agent_duties",
        sa.Column("id", sa.Text(), primary_key=True), ws(),
        sa.Column("agent_name", sa.Text(), nullable=False),
        sa.Column("responsibilities", sa.Text(), nullable=True),
        sa.Column("paused", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("quiet_start", sa.Integer(), nullable=True),
        sa.Column("quiet_end", sa.Integer(), nullable=True),
        sa.Column("timezone", sa.Text(), nullable=False, server_default=sa.text("'UTC'")),
        sa.Column("daily_run_limit", sa.Integer(), nullable=True),
        sa.Column("allowed_targets", JSONB(), nullable=False, server_default=sa.text("'[\"personal\"]'")),
        sa.Column("escalate_to", sa.Text(), nullable=True),
        sa.Column("updated_by", sa.Text(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
    )
    op.create_index("uq_muzmesh_agent_duty", "muzmesh_agent_duties", ["workspace_id", "agent_name"], unique=True)
    op.create_table(
        "muzmesh_workspace_stop",
        sa.Column("workspace_id", UUID(as_uuid=False), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("stopped", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("stopped_by", sa.Text(), nullable=True),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
    )
    op.create_table(
        "muzmesh_routine_skips",
        sa.Column("id", sa.Text(), primary_key=True), ws(),
        sa.Column("routine_id", sa.Text(), nullable=False),
        sa.Column("agent_name", sa.Text(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
    )
    op.create_index("idx_muzmesh_routine_skips_routine", "muzmesh_routine_skips", ["routine_id", "created_at"])


def downgrade():
    op.drop_index("idx_muzmesh_routine_skips_routine", "muzmesh_routine_skips")
    op.drop_table("muzmesh_routine_skips")
    op.drop_table("muzmesh_workspace_stop")
    op.drop_index("uq_muzmesh_agent_duty", "muzmesh_agent_duties")
    op.drop_table("muzmesh_agent_duties")
