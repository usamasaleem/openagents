"""Independent team projects. Never copy personal settings."""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB, UUID

deployment_backward_compatible = True
revision = "112"
down_revision = "111"
branch_labels = depends_on = None


def upgrade():
    op.create_table(
        "muzmesh_team_projects",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("workspace_id", UUID(as_uuid=False), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("owner", sa.Text(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("state", JSONB(), nullable=False),
    )
    op.create_index("ix_muzmesh_team_projects_workspace_id", "muzmesh_team_projects", ["workspace_id"])


def downgrade():
    op.drop_table("muzmesh_team_projects")
