"""Muzmesh: saved sign-ins for the built-in local browser.

Set MUZMESH_BROWSER_PROFILES_DIR to a private folder to turn this on. Each
saved browser is one JSON file of cookies and site storage, and each agent gets
its own on the first tab it opens. Without the setting nothing changes.

The files hold live sign-ins in plain text (mode 0600). An agent's `source` is
self-declared, so ownership here keeps agents out of each other's way; it is not
a security boundary.
"""

import json
import os
import re
import uuid
from pathlib import Path
from typing import Optional

_ID = re.compile(r"^local-[0-9a-f]{32}$")


def profiles_dir() -> Optional[Path]:
    value = os.environ.get("MUZMESH_BROWSER_PROFILES_DIR", "").strip()
    return Path(value).expanduser() if value else None


def enabled() -> bool:
    return profiles_dir() is not None


def new_id() -> str:
    return f"local-{uuid.uuid4().hex}"


def is_profile(profile_id: Optional[str]) -> bool:
    return bool(profile_id and _ID.match(profile_id))


def _path(profile_id: str) -> Path:
    if not is_profile(profile_id) or not enabled():
        raise ValueError("Not a saved browser")
    return profiles_dir() / f"{profile_id}.json"


def load(profile_id: str) -> Optional[dict]:
    try:
        return json.loads(_path(profile_id).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def save(profile_id: str, state: dict) -> None:
    path = _path(profile_id)
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    temp = path.with_suffix(".tmp")
    fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as handle:
        json.dump(state, handle)
    os.replace(temp, path)


def delete(profile_id: str) -> None:
    if enabled() and is_profile(profile_id):
        _path(profile_id).unlink(missing_ok=True)


def agent_of(source: Optional[str]) -> Optional[str]:
    prefix = "openagents:"
    if source and source.startswith(prefix) and source[len(prefix):]:
        return source[len(prefix):]
    return None


def may_use(context, source: Optional[str]) -> bool:
    """False when an agent asks for another agent's unshared saved browser."""
    agent = agent_of(source)
    owner = agent_of(context.created_by)
    if not agent or not owner or agent == owner:
        return True
    shared = context.shared_with or []
    return agent in shared or source in shared
