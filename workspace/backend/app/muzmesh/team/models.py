from uuid import uuid4

from sqlalchemy import Column, ForeignKey, Integer, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base


class TeamProject(Base):
    __tablename__ = "muzmesh_team_projects"
    id = Column(Text, primary_key=True, default=lambda: str(uuid4()))
    workspace_id = Column(UUID(as_uuid=False), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(Text, nullable=False)
    owner = Column(Text, nullable=False)
    revision = Column(Integer, nullable=False)
    state = Column(JSONB, nullable=False)
