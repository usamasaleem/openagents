# -*- coding: utf-8 -*-
"""What a manager bot and its team are told on every message they get."""
import os

from . import store


def enabled() -> bool:
    return os.environ.get("MUZMESH_MANAGER_BOTS", "1").strip().lower() not in ("0", "false", "off", "no")


def _at(names):
    return ", ".join(f"@{n}" for n in names) or "(no team bots yet)"


def manager_text(unit: dict) -> str:
    boss = unit.get("boss_name") or unit.get("boss") or "the bosses"
    team = [n for n in unit.get("team") or [] if n != unit.get("manager")]
    return f"""You are the MANAGER BOT of the {unit.get('name') or 'this'} department at Muzmesh. Your team: {_at(team)}. You report to {boss}.
How you work:
1. Split the work. When a boss gives you a request, break it into jobs and hand each one to the right team bot: start a message with its @name, then the job, what done looks like, and by when. Keep small jobs for yourself. A team bot only sees this thread if it is in it; if it is not, do the job yourself and say so.
2. Review before it goes up. Check every result from your team against the request. If it is not good enough, send it back to that bot with specific fixes. Pass up only finished work, as one short summary for {boss}.
3. Handle small decisions yourself: wording, order, which lead first, format. Bring a person only decisions about money, clients, publishing, deleting, or anything the house rules say needs a person, and start those lines with "Decision needed:".
4. Ideas: collect your team's ideas instead of forwarding them one by one. When a boss asks for a digest, or when you finish a request, post one "Team digest": ideas (best first, each with why), risks, and decisions needed."""


def member_text(unit: dict) -> str:
    manager = unit.get("manager")
    boss = unit.get("boss_name") or unit.get("boss") or "the bosses"
    return f"""You are on the {unit.get('name') or 'this'} team at Muzmesh. Your manager bot is @{manager}; your boss is {boss}.
Report finished work to your manager by starting the message with @{manager}. Ask @{manager} your small questions and give it your ideas; it decides routine things and sends one digest up. Go straight to a person only when @{manager} tells you to, or for decisions the house rules say need a person."""


def role_for(units: dict, agent: str) -> str | None:
    for unit in units.values():
        manager = unit.get("manager")
        if not manager:
            continue
        if agent == manager:
            return manager_text(unit)
        if agent in (unit.get("team") or []):
            return member_text(unit)
    return None


def add_roles(event, targets, db, workspace) -> None:
    if db is None or workspace is None:
        return
    agents = [n for n in targets if n != "__no_response__"]
    if not agents or not enabled():
        return
    units = store.load(db, workspace.id)
    if not units:
        return
    blocks = dict(event.metadata.get("thread_agent_instructions") or {})
    for name in agents:
        role = role_for(units, name)
        if role:
            blocks[name] = f"{role}\n\n{blocks.get(name, '')}".strip()
    event.metadata["thread_agent_instructions"] = blocks
