"""Operations: error reports and message retention (Muzmesh, Phase 15)."""
from sqlalchemy import Column, DateTime, ForeignKey, Index, Integer, Text, text
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base


class ErrorReport(Base):
    """One distinct error (same fingerprint = same row, counted). Server and browser."""
    __tablename__ = "muzmesh_error_reports"
    id = Column(Text, primary_key=True)
    workspace_id = Column(UUID(as_uuid=False), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=True)
    fingerprint = Column(Text, nullable=False)
    source = Column(Text, nullable=False)          # server | browser
    kind = Column(Text, nullable=False)            # exception class / error name
    message = Column(Text, nullable=False)
    stack = Column(Text, nullable=True)
    path = Column(Text, nullable=True)             # no query string, ever
    request_id = Column(Text, nullable=True)       # last occurrence
    count = Column(Integer, nullable=False, server_default=text("1"), default=1)
    first_at = Column(DateTime(timezone=True), nullable=False, server_default=text("CURRENT_TIMESTAMP"))
    last_at = Column(DateTime(timezone=True), nullable=False, server_default=text("CURRENT_TIMESTAMP"))

    __table_args__ = (Index("uq_muzmesh_error_fp", "fingerprint", unique=True),)


class RetentionPolicy(Base):
    """Delete chat messages older than `message_days`. Off (null) unless an admin sets it."""
    __tablename__ = "muzmesh_retention"
    workspace_id = Column(UUID(as_uuid=False), ForeignKey("workspaces.id", ondelete="CASCADE"), primary_key=True)
    message_days = Column(Integer, nullable=True)
    updated_by = Column(Text, nullable=True)
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=text("CURRENT_TIMESTAMP"))
    last_run_at = Column(DateTime(timezone=True), nullable=True)
    last_deleted = Column(Integer, nullable=True)
