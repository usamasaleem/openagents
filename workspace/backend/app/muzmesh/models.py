# -*- coding: utf-8 -*-
"""Every Muzmesh extension table, imported at the end of app/models.py."""

from app.muzmesh.usage.models import *  # noqa: F401,F403
from app.muzmesh.commands.models import *  # noqa: F401,F403
from app.muzmesh.team.models import TeamProject  # noqa: F401
from app.muzmesh.business.models import BusinessRecord  # noqa: F401
from app.muzmesh.collab.models import PresenceRecord  # noqa: F401
from app.muzmesh.artifacts.models import ArtifactComment, ArtifactRevision  # noqa: F401
from app.muzmesh.employees.models import AgentDuty, RoutineSkip, WorkspaceStop  # noqa: F401
from app.muzmesh.ops.models import ErrorReport, RetentionPolicy  # noqa: F401
