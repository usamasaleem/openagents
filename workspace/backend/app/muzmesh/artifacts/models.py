from sqlalchemy import BigInteger, Column, DateTime, ForeignKey, Index, Integer, Text, text
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base


class ArtifactRevision(Base):
    """One immutable version of a workspace file. Its bytes are a separate copy."""
    __tablename__ = "muzmesh_artifact_revisions"
    id = Column(Text, primary_key=True)
    workspace_id = Column(UUID(as_uuid=False), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False)
    file_id = Column(Text, ForeignKey("files.id", ondelete="CASCADE"), nullable=False)
    number = Column(Integer, nullable=False)
    parent_id = Column(Text, nullable=True)
    author = Column(Text, nullable=False)  # "human:<email>" | "openagents:<agent>"
    sha256 = Column(Text, nullable=False)
    size = Column(BigInteger, nullable=False)
    content_type = Column(Text, nullable=False)
    storage_key = Column(Text, nullable=False)
    note = Column(Text, nullable=True)  # "restored revision 2", "original"
    # published: was the file's content. proposed: an edit that clashed with newer work,
    # waiting for a person to accept (-> accepted) or reject (-> rejected).
    status = Column(Text, nullable=False, server_default=text("'published'"), default="published")
    base_id = Column(Text, nullable=True)  # the version a proposal or merge started from
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=text("CURRENT_TIMESTAMP"))

    __table_args__ = (Index("uq_muzmesh_artifact_revision", "file_id", "number", unique=True),)


class ArtifactComment(Base):
    """Feedback on a file, tied to the version it was written against."""
    __tablename__ = "muzmesh_artifact_comments"
    id = Column(Text, primary_key=True)
    workspace_id = Column(UUID(as_uuid=False), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False)
    file_id = Column(Text, ForeignKey("files.id", ondelete="CASCADE"), nullable=False)
    revision_id = Column(Text, nullable=True)
    quote = Column(Text, nullable=True)  # the passage it is about
    body = Column(Text, nullable=False)
    author = Column(Text, nullable=False)
    resolved_by = Column(Text, nullable=True)
    resolved_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=text("CURRENT_TIMESTAMP"))

    __table_args__ = (Index("idx_muzmesh_artifact_comments_file", "file_id"),)
