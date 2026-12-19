# -*- coding: utf-8 -*-
"""
Websites: the company's sites a workspace looks after (name, live and test
address, code repository, owning agent). One JSON file per workspace, like
lessons, so no database table and no migration.

Folder: MUZMESH_WEBSITES_DIR, else a `websites` folder next to
MUZMESH_LESSONS_DIR. Neither set = the feature is off on this server.
"""

import json
import os
import re
import secrets
import time
from pathlib import Path
from typing import Optional
from urllib.parse import urlparse

MAX_SITES = 40
_ID = re.compile(r"^[A-Za-z0-9-]{1,64}$")
_REPO = re.compile(r"^[A-Za-z0-9_-]+/[A-Za-z0-9_][A-Za-z0-9_.-]*$")
_AGENT = re.compile(r"^[A-Za-z0-9_.-]{1,80}$")
FIELDS = ("name", "liveUrl", "testUrl", "repo", "owner", "notes")


def folder() -> Optional[Path]:
    raw = os.environ.get("MUZMESH_WEBSITES_DIR", "").strip()
    if raw:
        return Path(raw).expanduser()
    lessons = os.environ.get("MUZMESH_LESSONS_DIR", "").strip()
    return Path(lessons).expanduser().parent / "websites" if lessons else None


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
        items = json.loads(path.read_text(encoding="utf-8")).get("sites", [])
    except (OSError, ValueError, AttributeError):
        return []
    return [i for i in items if isinstance(i, dict) and _ID.match(str(i.get("id", "")))]


def _save(workspace_id: str, items: list[dict]) -> bool:
    path = _path(workspace_id)
    if path is None:
        return False
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps({"sites": items}, ensure_ascii=False), encoding="utf-8")
    os.chmod(temp, 0o600)
    os.replace(temp, path)
    return True


def _url(value) -> tuple[Optional[str], str]:
    text = str(value or "").strip()
    if not text:
        return None, ""
    if "://" not in text:
        text = "https://" + text
    parsed = urlparse(text)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
        return None, "Use an https:// web address"
    return text[:300], ""


def clean(data: dict) -> tuple[Optional[dict], str]:
    """Validated site fields, or a problem a person can act on."""
    name = " ".join(str(data.get("name") or "").split())[:80]
    if len(name) < 2:
        return None, "Give the website a name"
    live, problem = _url(data.get("liveUrl"))
    if problem or not live:
        return None, problem or "Add the live web address"
    test, problem = _url(data.get("testUrl"))
    if problem:
        return None, "Test version: " + problem
    repo = str(data.get("repo") or "").strip().removeprefix("https://github.com/").strip("/") or None
    if repo and not _REPO.match(repo):
        return None, "Repository looks like owner/name"
    owner = str(data.get("owner") or "").strip() or None
    if owner and not _AGENT.match(owner):
        return None, "Unknown owner"
    notes = str(data.get("notes") or "").strip()[:500]
    return {"name": name, "liveUrl": live, "testUrl": test, "repo": repo, "owner": owner, "notes": notes}, ""


def add(workspace_id: str, data: dict) -> tuple[Optional[dict], str]:
    fields, problem = clean(data)
    if problem:
        return None, problem
    items = load(workspace_id)
    if len(items) >= MAX_SITES:
        return None, "Too many websites"
    site = {"id": secrets.token_hex(6), **fields, "created": int(time.time())}
    if not _save(workspace_id, items + [site]):
        return None, "Websites are not set up on this server"
    return site, ""


def update(workspace_id: str, site_id: str, data: dict) -> tuple[Optional[dict], str]:
    items = load(workspace_id)
    site = next((i for i in items if i["id"] == site_id), None)
    if not site:
        return None, "Website not found"
    fields, problem = clean(data)
    if problem:
        return None, problem
    site.update(fields, updated=int(time.time()))
    _save(workspace_id, items)
    return site, ""


def remove(workspace_id: str, site_id: str) -> bool:
    items = load(workspace_id)
    kept = [i for i in items if i["id"] != site_id]
    if len(kept) == len(items):
        return False
    _save(workspace_id, kept)
    return True
