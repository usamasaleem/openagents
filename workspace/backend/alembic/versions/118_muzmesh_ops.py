"""Operations: error reports and message retention policy (Muzmesh)."""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

deployment_backward_compatible = True
revision = "118"
down_revision = "117"
branch_labels = depends_on = None


def upgrade():
    ws = lambda **kw: sa.Column("workspace_id", UUID(as_uuid=False), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), **kw)
    now = sa.text("CURRENT_TIMESTAMP")
    op.create_table(
        "muzmesh_error_reports",
        sa.Column("id", sa.Text(), primary_key=True), ws(nullable=True),
        sa.Column("fingerprint", sa.Text(), nullable=False),
        sa.Column("source", sa.Text(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("stack", sa.Text(), nullable=True),
        sa.Column("path", sa.Text(), nullable=True),
        sa.Column("request_id", sa.Text(), nullable=True),
        sa.Column("count", sa.Integer(), nullable=False, server_default=sa.text("1")),
        sa.Column("first_at", sa.DateTime(timezone=True), nullable=False, server_default=now),
        sa.Column("last_at", sa.DateTime(timezone=True), nullable=False, server_default=now),
    )
    op.create_index("uq_muzmesh_error_fp", "muzmesh_error_reports", ["fingerprint"], unique=True)
    op.create_table(
        "muzmesh_retention",
        ws(primary_key=True),
        sa.Column("message_days", sa.Integer(), nullable=True),
        sa.Column("updated_by", sa.Text(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=now),
        sa.Column("last_run_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_deleted", sa.Integer(), nullable=True),
    )


def downgrade():
    op.drop_table("muzmesh_retention")
    op.drop_index("uq_muzmesh_error_fp", table_name="muzmesh_error_reports")
    op.drop_table("muzmesh_error_reports")
