from uuid import uuid4

from sqlalchemy import Column, ForeignKey, Integer, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base


class BusinessRecord(Base):
    """A sales, design or marketing item. Access comes from its team project."""
    __tablename__ = "muzmesh_business_records"
    id = Column(Text, primary_key=True, default=lambda: str(uuid4()))
    workspace_id = Column(UUID(as_uuid=False), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    project_id = Column(Text, ForeignKey("muzmesh_team_projects.id", ondelete="CASCADE"), nullable=False, index=True)
    module = Column(Text, nullable=False)
    title = Column(Text, nullable=False)
    stage = Column(Text, nullable=False)
    assignee = Column(Text, nullable=True)
    due = Column(Text, nullable=True)
    created_by = Column(Text, nullable=False)
    revision = Column(Integer, nullable=False)
    # details, links, feedback, threads, history
    data = Column(JSONB, nullable=False)
