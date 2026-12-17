"""Phase 7 business records (sales, design, marketing), scoped to team projects."""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB, UUID

deployment_backward_compatible = True
revision = "113"
down_revision = "112"
branch_labels = depends_on = None


def upgrade():
    op.create_table(
        "muzmesh_business_records",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("workspace_id", UUID(as_uuid=False), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("project_id", sa.Text(), sa.ForeignKey("muzmesh_team_projects.id", ondelete="CASCADE"), nullable=False),
        sa.Column("module", sa.Text(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("stage", sa.Text(), nullable=False),
        sa.Column("assignee", sa.Text(), nullable=True),
        sa.Column("due", sa.Text(), nullable=True),
        sa.Column("created_by", sa.Text(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("data", JSONB(), nullable=False),
    )
    op.create_index("ix_muzmesh_business_records_workspace_id", "muzmesh_business_records", ["workspace_id"])
    op.create_index("ix_muzmesh_business_records_project_id", "muzmesh_business_records", ["project_id"])


def downgrade():
    op.drop_table("muzmesh_business_records")
