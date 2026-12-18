# -*- coding: utf-8 -*-
"""
Lessons: what a team's agents know ("landbook means land-book.com"). One JSON
file per workspace in MUZMESH_LESSONS_DIR, shared with the connector on the same
machine, so no database.

Only `approved` lessons are shown to agents. The connector's chat review writes
this file and approves safe items itself; risky ones, and anything proposed
through the API by an agent, stay `pending` until a person decides.
"""

import json
import os
import re
import secrets
import time
from pathlib import Path
from typing import Optional

MAX_TEXT = 400
MAX_PENDING = 30
MAX_APPROVED = 80  # the review keeps up to 55; the rest is for people
STATUSES = ("pending", "approved", "rejected")
_SECRET = re.compile(r"[A-Za-z0-9_\-]{28,}|\b(?:sk|pk|ghp|xox[a-z])[-_][A-Za-z0-9_\-]{10,}", re.I)
_ID = re.compile(r"^[A-Za-z0-9-]{1,64}$")


def folder() -> Optional[Path]:
    raw = os.environ.get("MUZMESH_LESSONS_DIR", "").strip()
    return Path(raw).expanduser() if raw else None


def _path(workspace_id: str) -> Optional[Path]:
    base = folder()
    if base is None or not _ID.match(workspace_id or ""):
        return None
    return base / f"{workspace_id}.json"


def load(workspace_id: str) -> list[dict]:
    path = _path(workspace_id)
    if path is None:
        return []
    try:
        items = json.loads(path.read_text(encoding="utf-8")).get("lessons", [])
    except (OSError, ValueError, AttributeError):
        return []
    return [i for i in items if isinstance(i, dict) and i.get("status") in STATUSES]


def _save(workspace_id: str, items: list[dict]) -> bool:
    path = _path(workspace_id)
    if path is None:
        return False
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps({"lessons": items}, ensure_ascii=False), encoding="utf-8")
    os.chmod(temp, 0o600)
    os.replace(temp, path)
    return True


def clean(text: str) -> str:
    return " ".join(str(text or "").split())[:MAX_TEXT]


def _key(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def propose(workspace_id: str, text: str, agent: Optional[str] = None, source: str = "agent") -> tuple[Optional[dict], str]:
    """(lesson, problem). A repeat of any existing lesson is quietly ignored."""
    text = clean(text)
    if len(text) < 12:
        return None, "A lesson needs at least a short sentence"
    if _SECRET.search(text):
        return None, "A lesson must not contain keys or tokens"
    items = load(workspace_id)
    same = next((i for i in items if _key(i["text"]) == _key(text)), None)
    if same:
        return same, ""
    if sum(1 for i in items if i["status"] == "pending") >= MAX_PENDING:
        return None, "Too many lessons are waiting for review"
    lesson = {
        "id": secrets.token_hex(6), "text": text, "agent": agent or None,
        "status": "pending", "source": source if source in ("agent", "learned", "person", "audit") else "agent",
        "created": int(time.time()),
    }
    if not _save(workspace_id, items + [lesson]):
        return None, "Lessons are not set up on this server"
    return lesson, ""


def decide(workspace_id: str, lesson_id: str, status: str) -> tuple[Optional[dict], str]:
    items = load(workspace_id)
    lesson = next((i for i in items if i["id"] == lesson_id), None)
    if not lesson:
        return None, "Lesson not found"
    if status == "approved" and lesson["status"] != "approved" and sum(1 for i in items if i["status"] == "approved") >= MAX_APPROVED:
        return None, "Too many approved lessons: remove one first"
    lesson["status"] = status
    lesson["decided"] = int(time.time())
    _save(workspace_id, items)
    return lesson, ""


def remove(workspace_id: str, lesson_id: str) -> bool:
    items = load(workspace_id)
    kept = [i for i in items if i["id"] != lesson_id]
    if len(kept) == len(items):
        return False
    _save(workspace_id, kept)
    return True
