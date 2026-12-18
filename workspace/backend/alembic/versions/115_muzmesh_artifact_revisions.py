"""Revision history for workspace files (Muzmesh artifacts)."""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

deployment_backward_compatible = True
revision = "115"
down_revision = "114"
branch_labels = depends_on = None


def upgrade():
    op.create_table(
        "muzmesh_artifact_revisions",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("workspace_id", UUID(as_uuid=False), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("file_id", sa.Text(), sa.ForeignKey("files.id", ondelete="CASCADE"), nullable=False),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("parent_id", sa.Text(), nullable=True),
        sa.Column("author", sa.Text(), nullable=False),
        sa.Column("sha256", sa.Text(), nullable=False),
        sa.Column("size", sa.BigInteger(), nullable=False),
        sa.Column("content_type", sa.Text(), nullable=False),
        sa.Column("storage_key", sa.Text(), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
    )
    op.create_index("uq_muzmesh_artifact_revision", "muzmesh_artifact_revisions", ["file_id", "number"], unique=True)


def downgrade():
    op.drop_index("uq_muzmesh_artifact_revision", "muzmesh_artifact_revisions")
    op.drop_table("muzmesh_artifact_revisions")
