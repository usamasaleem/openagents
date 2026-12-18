from sqlalchemy import BigInteger, Column, ForeignKey, Text
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base


class PresenceRecord(Base):
    """When a signed-in person last had the workspace open. Members can see it."""
    __tablename__ = "muzmesh_presence"
    workspace_id = Column(UUID(as_uuid=False), ForeignKey("workspaces.id", ondelete="CASCADE"), primary_key=True)
    email = Column(Text, primary_key=True)
    seen_at = Column(BigInteger, nullable=False)
