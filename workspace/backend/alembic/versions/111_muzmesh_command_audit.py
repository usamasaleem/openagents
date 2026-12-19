"""Slash-command audit log."""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

# New table only; old application versions ignore it.
deployment_backward_compatible = True
revision = "111"
down_revision = "110"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "muzmesh_command_audit",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("workspace_id", UUID(as_uuid=False), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("agent_name", sa.Text(), nullable=False),
        sa.Column("channel", sa.Text(), nullable=True),
        sa.Column("request_id", sa.Text(), nullable=True),
        sa.Column("command", sa.Text(), nullable=False),
        sa.Column("args", sa.Text(), nullable=True),
        sa.Column("actor_email", sa.Text(), nullable=True),
        sa.Column("actor_role", sa.Text(), nullable=True),
        sa.Column("decision", sa.Text(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("destructive", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("confirmed", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("outcome", sa.Text(), nullable=True),
        sa.Column("outcome_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("NOW()")),
    )
    op.create_index("idx_muzmesh_cmd_audit_ws_time", "muzmesh_command_audit", ["workspace_id", "created_at"])
    op.create_index("idx_muzmesh_cmd_audit_request", "muzmesh_command_audit", ["workspace_id", "request_id"])


def downgrade():
    op.drop_index("idx_muzmesh_cmd_audit_request", table_name="muzmesh_command_audit")
    op.drop_index("idx_muzmesh_cmd_audit_ws_time", table_name="muzmesh_command_audit")
    op.drop_table("muzmesh_command_audit")
