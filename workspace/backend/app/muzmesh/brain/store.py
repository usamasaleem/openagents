# -*- coding: utf-8 -*-
"""
Company brain: what agents need to help run the business, in one JSON file per
workspace next to the lessons (MUZMESH_LESSONS_DIR), so no database table.

- profile: facts people keep current (markets, ideal client, strengths...).
- goals: ongoing objectives with a target, deadline and owning department.
- recommendations: proposals from agents or people, each with evidence, that a
  person approves, rejects, snoozes or dismisses.

Noise limits: at most MAX_OPEN_PER_DEPT open recommendations per department
made in the last 7 days, the same title can't be open twice, and an open
recommendation nobody acted on expires after EXPIRE_DAYS.
"""

import json
import os
import re
import secrets
import time
from pathlib import Path
from typing import Optional

DEPARTMENTS = ("sales", "marketing", "design", "development", "company")
URGENCY = ("low", "medium", "high")
CONFIDENCE = ("low", "medium", "high")
GOAL_STATUS = ("active", "paused", "done", "dropped")
AUTONOMY = ("suggest", "prepare", "internal")
OPEN = ("new", "snoozed")
DECISIONS = {"approve": "approved", "reject": "rejected", "dismiss": "dismissed", "snooze": "snoozed", "reopen": "new"}
MAX_OPEN_PER_DEPT = 3
EXPIRE_DAYS = 14
DAY = 86400
PROFILE_FIELDS = {
    "summary": 600, "offer": 900, "pricing": 500, "capacity": 200, "idealClient": 600,
    "markets": 400, "strengths": 500, "weaknesses": 500, "competitors": 500, "notes": 800,
}
_ID = re.compile(r"^[A-Za-z0-9-]{1,64}$")
_SECRET = re.compile(r"[A-Za-z0-9_\-]{40,}|\b(?:sk|pk|ghp|xox[a-z])[-_][A-Za-z0-9_\-]{10,}", re.I)


def folder() -> Optional[Path]:
    raw = os.environ.get("MUZMESH_LESSONS_DIR", "").strip()
    return Path(raw).expanduser() if raw else None


def _path(workspace_id: str) -> Optional[Path]:
    base = folder()
    if base is None or not _ID.match(workspace_id or ""):
        return None
    return base / f"brain-{workspace_id}.json"


def _empty() -> dict:
    return {"profile": {}, "goals": [], "recommendations": []}


def load(workspace_id: str) -> dict:
    path = _path(workspace_id)
    if path is None:
        return _empty()
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return _empty()
    if not isinstance(data, dict):
        return _empty()
    out = _empty()
    out["profile"] = data.get("profile") if isinstance(data.get("profile"), dict) else {}
    out["goals"] = [g for g in data.get("goals", []) if isinstance(g, dict)]
    out["recommendations"] = [r for r in data.get("recommendations", []) if isinstance(r, dict)]
    return out


def _save(workspace_id: str, data: dict) -> bool:
    path = _path(workspace_id)
    if path is None:
        return False
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    os.chmod(temp, 0o600)
    os.replace(temp, path)
    return True


def _text(value, limit: int) -> str:
    return str(value or "").strip()[:limit]


def _line(value, limit: int) -> str:
    return " ".join(str(value or "").split())[:limit]


def _choice(value, options, default):
    value = str(value or "").strip().lower()
    return value if value in options else default


def _key(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


# --- profile -----------------------------------------------------------------

def set_profile(workspace_id: str, fields: dict, by: str) -> tuple[Optional[dict], str]:
    profile = {k: _text(fields.get(k), n) for k, n in PROFILE_FIELDS.items()}
    if any(_SECRET.search(v) for v in profile.values()):
        return None, "The profile must not contain keys or tokens"
    data = load(workspace_id)
    data["profile"] = {**profile, "updated": int(time.time()), "updatedBy": by}
    if not _save(workspace_id, data):
        return None, "The company brain is not set up on this server"
    return data["profile"], ""


# --- goals -------------------------------------------------------------------

def _goal_fields(raw: dict) -> tuple[Optional[dict], str]:
    title = _line(raw.get("title"), 160)
    if len(title) < 4:
        return None, "Give the goal a short title"
    target = raw.get("target")
    progress = raw.get("progress")
    try:
        target = None if target in (None, "") else float(target)
        progress = 0.0 if progress in (None, "") else float(progress)
    except (TypeError, ValueError):
        return None, "Target and progress must be numbers"
    if target is not None and target <= 0:
        return None, "The target must be above zero"
    deadline = _line(raw.get("deadline"), 10) or None
    if deadline and not re.match(r"^\d{4}-\d{2}-\d{2}$", deadline):
        return None, "Use a date like 2027-01-31"
    return {
        "title": title, "why": _text(raw.get("why"), 600), "target": target, "unit": _line(raw.get("unit"), 40),
        "progress": max(progress, 0.0), "deadline": deadline,
        "department": _choice(raw.get("department"), DEPARTMENTS, "company"),
        "status": _choice(raw.get("status"), GOAL_STATUS, "active"),
        "autonomy": _choice(raw.get("autonomy"), AUTONOMY, "prepare"),
    }, ""


def add_goal(workspace_id: str, raw: dict, by: str) -> tuple[Optional[dict], str]:
    fields, problem = _goal_fields(raw)
    if problem:
        return None, problem
    data = load(workspace_id)
    if len(data["goals"]) >= 30:
        return None, "Too many goals: finish or remove one first"
    goal = {"id": secrets.token_hex(6), **fields, "created": int(time.time()), "createdBy": by}
    data["goals"].append(goal)
    if not _save(workspace_id, data):
        return None, "The company brain is not set up on this server"
    return goal, ""


def update_goal(workspace_id: str, goal_id: str, raw: dict) -> tuple[Optional[dict], str]:
    data = load(workspace_id)
    goal = next((g for g in data["goals"] if g.get("id") == goal_id), None)
    if not goal:
        return None, "Goal not found"
    fields, problem = _goal_fields({**goal, **raw})
    if problem:
        return None, problem
    goal.update(fields, updated=int(time.time()))
    _save(workspace_id, data)
    return goal, ""


def remove_goal(workspace_id: str, goal_id: str) -> bool:
    data = load(workspace_id)
    kept = [g for g in data["goals"] if g.get("id") != goal_id]
    if len(kept) == len(data["goals"]):
        return False
    data["goals"] = kept
    _save(workspace_id, data)
    return True


# --- recommendations ---------------------------------------------------------

def _expire(data: dict, now: int) -> bool:
    changed = False
    for r in data["recommendations"]:
        if r.get("status") == "snoozed" and r.get("snoozedUntil", 0) <= now:
            r["status"] = "new"
            changed = True
        if r.get("status") == "new" and now - r.get("created", now) > EXPIRE_DAYS * DAY:
            r["status"] = "expired"
            changed = True
    # Keep the file small: decided items older than 90 days go.
    before = len(data["recommendations"])
    data["recommendations"] = [r for r in data["recommendations"]
                               if r.get("status") in OPEN or now - r.get("decided", r.get("created", now)) < 90 * DAY]
    return changed or len(data["recommendations"]) != before


def recommendations(workspace_id: str) -> list[dict]:
    data = load(workspace_id)
    _expire(data, int(time.time()))
    return data["recommendations"]


def _evidence(items) -> list[dict]:
    out = []
    for item in items if isinstance(items, list) else []:
        if isinstance(item, str):
            item = {"text": item}
        if not isinstance(item, dict):
            continue
        text = _line(item.get("text"), 300)
        url = _line(item.get("url"), 400)
        if url and not re.match(r"^https?://", url):
            url = ""
        if text or url:
            out.append({"text": text, "url": url or None})
    return out[:8]


def propose(workspace_id: str, raw: dict, source: str, by: str, *, approved_ids=()) -> tuple[Optional[dict], str]:
    title = _line(raw.get("title"), 140)
    why = _text(raw.get("why"), 1200)
    action = _text(raw.get("nextAction"), 600)
    if len(title) < 6 or len(why) < 20 or len(action) < 6:
        return None, "A recommendation needs a title, why it matters and a next action"
    blob = " ".join([title, why, action, _text(raw.get("value"), 400), _text(raw.get("uncertainties"), 600)])
    if _SECRET.search(blob):
        return None, "A recommendation must not contain keys or tokens"
    department = _choice(raw.get("department"), DEPARTMENTS, "company")
    now = int(time.time())
    data = load(workspace_id)
    _expire(data, now)
    open_items = [r for r in data["recommendations"] if r.get("status") in OPEN and r["id"] not in approved_ids]
    same = next((r for r in open_items if _key(r["title"]) == _key(title)), None)
    if same:
        return same, ""
    recent = [r for r in open_items if r.get("department") == department and now - r.get("created", 0) < 7 * DAY]
    if source == "agent" and len(recent) >= MAX_OPEN_PER_DEPT:
        return None, (f"{department} already has {MAX_OPEN_PER_DEPT} open recommendations this week. "
                      "Wait for a decision, or send only your strongest one next week.")
    goal_id = _line(raw.get("goalId"), 64) or None
    if goal_id and not any(g.get("id") == goal_id for g in data["goals"]):
        goal_id = None
    evidence = _evidence(raw.get("evidence"))
    routines = raw.get("routines") or []
    if routines and (not evidence or not any(g["id"] == goal_id and g["status"] == "active" for g in data["goals"])):
        return None, "A routine plan needs evidence and an active goal"
    if routines and any(_SECRET.search(f"{r['name']} {r['message']}") for r in routines):
        return None, "A routine plan must not contain keys or tokens"
    rec = {
        "id": secrets.token_hex(6), "title": title, "why": why, "nextAction": action,
        "department": department, "source": source, "by": _line(by, 80),
        "evidence": evidence, "supported": bool(evidence),
        "value": _text(raw.get("value"), 400),
        "urgency": _choice(raw.get("urgency"), URGENCY, "medium"),
        "confidence": _choice(raw.get("confidence"), CONFIDENCE, "medium"),
        "uncertainties": _text(raw.get("uncertainties"), 600),
        "goalId": goal_id, "status": "new", "created": now,
    }
    if routines:
        rec["routines"] = routines
    data["recommendations"].append(rec)
    if not _save(workspace_id, data):
        return None, "The company brain is not set up on this server"
    return rec, ""


def decide(workspace_id: str, rec_id: str, action: str, by: str, note: str = "",
           task_id: Optional[str] = None, days: int = 3) -> tuple[Optional[dict], str]:
    status = DECISIONS.get(action)
    if not status:
        return None, "Unknown decision"
    data = load(workspace_id)
    rec = next((r for r in data["recommendations"] if r.get("id") == rec_id), None)
    if not rec:
        return None, "Recommendation not found"
    now = int(time.time())
    rec.update(status=status, decided=now, decidedBy=_line(by, 120), note=_text(note, 600))
    if status == "snoozed":
        rec["snoozedUntil"] = now + max(1, min(int(days or 3), 30)) * DAY
    if task_id:
        rec["taskId"] = _line(task_id, 80)
    _save(workspace_id, data)
    return rec, ""


def rank(items: list[dict]) -> list[dict]:
    """Open first; then high urgency, evidence, confidence, newest."""
    weight = {"high": 2, "medium": 1, "low": 0}
    return sorted(items, key=lambda r: (
        r.get("status") not in OPEN, -weight.get(r.get("urgency"), 1), not r.get("supported"),
        -weight.get(r.get("confidence"), 1), -r.get("created", 0)))
