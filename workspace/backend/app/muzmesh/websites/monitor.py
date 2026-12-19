# -*- coding: utf-8 -*-
"""
Website monitor: every few minutes, check each workspace's websites (live and
test address) and file one inbox notice when an address stops answering and
one when it is back. No model calls: this is a plain HTTP check.

An address counts as down only after DOWN_AFTER failed checks in a row, so a
single slow answer doesn't wake anyone. State lives in monitor-<ws>.json next
to the sites file.
"""

import asyncio
import json
import logging
import os
from pathlib import Path

from app.muzmesh.websites import status, store

log = logging.getLogger(__name__)
DOWN_AFTER = 2
INTERVAL_S = 600


def _state_path(base: Path, workspace_id: str) -> Path:
    return base / f"monitor-{workspace_id}.json"


def _load_state(path: Path) -> dict:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _save_state(path: Path, data: dict) -> None:
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(data), encoding="utf-8")
    os.chmod(temp, 0o600)
    os.replace(temp, path)


def step(previous: dict, up: bool) -> tuple[dict, str | None]:
    """New state for one address and the notice to send ('down', 'up' or None)."""
    fails = 0 if up else int(previous.get("fails", 0)) + 1
    was_down = bool(previous.get("down"))
    if not up and fails >= DOWN_AFTER and not was_down:
        return {"fails": fails, "down": True}, "down"
    if up and was_down:
        return {"fails": 0, "down": False}, "up"
    return {"fails": fails, "down": was_down}, None


async def check_workspace(workspace_id: str, notify_fn) -> list[tuple[str, str, str]]:
    """Check every address of one workspace; returns the notices sent."""
    base = store.folder()
    if base is None:
        return []
    sites = store.load(workspace_id)
    path = _state_path(base, workspace_id)
    state = _load_state(path)
    sent = []
    for site in sites:
        for label, url in (("live site", site.get("liveUrl")), ("test version", site.get("testUrl"))):
            if not url:
                continue
            status._cache.pop("u:" + url, None)  # always a fresh check
            result = await status.check(url)
            new, notice = step(state.get(url, {}), bool(result and result.get("up")))
            state[url] = new
            if notice:
                notify_fn(workspace_id, site, label, url, notice, result or {})
                sent.append((site.get("name", ""), label, notice))
    known = {u for s in sites for u in (s.get("liveUrl"), s.get("testUrl")) if u}
    _save_state(path, {u: v for u, v in state.items() if u in known})
    return sent


def _notify(workspace_id: str, site: dict, label: str, url: str, notice: str, result: dict) -> None:
    from app.database import SessionLocal
    from app.services.notify import notify
    name = site.get("name") or url
    if notice == "down":
        title = f"{name}: {label} is not answering"
        detail = f"HTTP {result['code']}" if result.get("code") else (result.get("problem") or "no answer")
        message = f"{url} failed {DOWN_AFTER} checks in a row ({detail}). Ask the site's owner to look into it."
    else:
        title = f"{name}: {label} is back"
        message = f"{url} is answering again."
    db = SessionLocal()
    try:
        notify(db, workspace_id, source="system:websites", title=title, message=message,
               priority="high" if notice == "down" else "normal", link_url=url, kind="website",
               push=notice == "down")
        db.commit()
    finally:
        db.close()


def _workspaces() -> list[str]:
    base = store.folder()
    if base is None or not base.is_dir():
        return []
    return [p.stem for p in base.glob("*.json") if not p.stem.startswith("monitor-")]


async def monitor_loop(interval_s: int = INTERVAL_S) -> None:
    await asyncio.sleep(90)
    while True:
        for workspace_id in _workspaces():
            try:
                await check_workspace(workspace_id, _notify)
            except Exception:
                log.exception("website monitor failed for %s", workspace_id)
        await asyncio.sleep(interval_s)
