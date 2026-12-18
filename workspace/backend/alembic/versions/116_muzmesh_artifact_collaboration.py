"""Proposed versions and comments on workspace files (Muzmesh artifacts)."""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

deployment_backward_compatible = True
revision = "116"
down_revision = "115"
branch_labels = depends_on = None


def upgrade():
    op.add_column("muzmesh_artifact_revisions", sa.Column("status", sa.Text(), nullable=False, server_default=sa.text("'published'")))
    op.add_column("muzmesh_artifact_revisions", sa.Column("base_id", sa.Text(), nullable=True))
    op.create_table(
        "muzmesh_artifact_comments",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("workspace_id", UUID(as_uuid=False), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("file_id", sa.Text(), sa.ForeignKey("files.id", ondelete="CASCADE"), nullable=False),
        sa.Column("revision_id", sa.Text(), nullable=True),
        sa.Column("quote", sa.Text(), nullable=True),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("author", sa.Text(), nullable=False),
        sa.Column("resolved_by", sa.Text(), nullable=True),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
    )
    op.create_index("idx_muzmesh_artifact_comments_file", "muzmesh_artifact_comments", ["file_id"])


def downgrade():
    op.drop_index("idx_muzmesh_artifact_comments_file", "muzmesh_artifact_comments")
    op.drop_table("muzmesh_artifact_comments")
    op.drop_column("muzmesh_artifact_revisions", "base_id")
    op.drop_column("muzmesh_artifact_revisions", "status")
