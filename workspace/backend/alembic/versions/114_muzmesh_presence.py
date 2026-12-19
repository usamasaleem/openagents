"""Who has the workspace open (Muzmesh collaboration)."""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

deployment_backward_compatible = True
revision = "114"
down_revision = "113"
branch_labels = depends_on = None


def upgrade():
    op.create_table(
        "muzmesh_presence",
        sa.Column("workspace_id", UUID(as_uuid=False), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("email", sa.Text(), primary_key=True),
        sa.Column("seen_at", sa.BigInteger(), nullable=False),
    )


def downgrade():
    op.drop_table("muzmesh_presence")
