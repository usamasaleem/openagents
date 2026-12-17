# -*- coding: utf-8 -*-
"""Rules for who may run which slash command on which agent. Pure functions.

Mirrors the connector catalog (packages/agent-connector/src/muzmesh/runtime-commands/catalog.js).
The connector is the second line of defence; this module is the first. A command
the backend refuses is never sent to the agent's computer.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Optional

COMMAND_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9:._-]{0,79}$")
MAX_ARGS = 4000
# Tab and space only: no newlines, NUL or other control characters in arguments.
_BAD_ARG_CHARS = re.compile(r"[\x00-\x08\x0a-\x1f\x7f]")

# Universal commands (name -> spec). `owner_only`: only the agent's owner may run it
# (it shows subscription or account detail). `mutates`: changes thread state.
UNIVERSAL: dict[str, dict] = {
    "help": {"desc": "List the commands this agent supports", "hint": ""},
    "status": {"desc": "Runtime, version, account and session status", "hint": ""},
    "model": {"desc": "Show or switch the model for this thread", "hint": "[model]"},
    "effort": {"desc": "Show or set the reasoning effort for this thread", "hint": "[level]"},
    "context": {"desc": "Context window utilization for this thread", "hint": ""},
    "compact": {"desc": "Compact this thread's conversation", "hint": "[focus instructions]", "mutates": True},
    "clear": {"desc": "Start a fresh conversation in this thread", "hint": "", "mutates": True, "aliases": ["new", "reset"]},
    "usage": {"desc": "Subscription usage and rate limits", "hint": "", "owner_only": True},
    "cost": {"desc": "Tokens and cost of this thread's session", "hint": ""},
    "mcp": {"desc": "MCP server status", "hint": ""},
    "skills": {"desc": "Skills and custom commands available to this agent", "hint": ""},
    "config": {"desc": "Effective runtime configuration", "hint": "", "owner_only": True},
    "stop": {"desc": "Stop the current task in this thread", "hint": ""},
}
ALIASES = {a: n for n, s in UNIVERSAL.items() for a in s.get("aliases", [])}

# Never sent to an agent, whatever the agent lists. Sign-in belongs in the agent's own
# settings, and nothing here may open a shell.
BLOCKED = {
    "login": "Sign in from the agent's settings, not from the chat.",
    "logout": "Sign out from the agent's settings, not from the chat.",
    "exit": "The agent keeps running between messages; use /stop to end the current task.",
    "quit": "The agent keeps running between messages; use /stop to end the current task.",
}
SHELL_LIKE = {
    "bash", "sh", "zsh", "fish", "dash", "ksh", "csh", "tcsh", "shell", "exec", "execute", "eval",
    "run", "terminal", "term", "cmd", "powershell", "pwsh", "sudo", "su", "ssh", "scp", "curl", "wget",
    "python", "python3", "node", "npm", "npx", "pip", "perl", "ruby", "php", "osascript", "open", "system",
}

# Needs an explicit confirm from the person, server-checked.
DESTRUCTIVE_UNIVERSAL = {"clear"}
_DESTRUCTIVE_NATIVE_RE = re.compile(
    r"^(delete|remove|rm|reset|clear|wipe|purge|rewind|undo|revert|restore|uninstall|forget|drop|erase|destroy|new)\b",
    re.IGNORECASE)


@dataclass(frozen=True)
class Decision:
    allowed: bool
    reason: str = ""
    message: str = ""


def canonical(name: str) -> str:
    """The universal name for an alias, else the name as given."""
    n = (name or "").strip().lstrip("/")
    low = n.lower()
    return ALIASES.get(low, low if low in UNIVERSAL else n)


def validate_command(name: str, args: str) -> Decision:
    n = (name or "").strip().lstrip("/")
    if not COMMAND_NAME_RE.match(n):
        return Decision(False, "invalid_name", "That is not a valid command name.")
    low = n.lower()
    if low in BLOCKED:
        return Decision(False, "blocked", BLOCKED[low])
    if low in SHELL_LIKE:
        return Decision(False, "blocked", "Shell and program-launching commands are not available from chat.")
    a = args or ""
    if len(a) > MAX_ARGS:
        return Decision(False, "args_too_long", f"Arguments are limited to {MAX_ARGS} characters.")
    if _BAD_ARG_CHARS.search(a):
        return Decision(False, "bad_args", "Arguments must be one line of plain text.")
    return Decision(True)


def is_destructive(name: str) -> bool:
    n = canonical(name)
    if n in UNIVERSAL:
        return n in DESTRUCTIVE_UNIVERSAL
    return bool(_DESTRUCTIVE_NATIVE_RE.match(n))


def is_owner_only(name: str) -> bool:
    n = canonical(name)
    return bool(UNIVERSAL.get(n, {}).get("owner_only"))


def role_rank(role: Optional[str]) -> int:
    return {"viewer": 0, "member": 1, "admin": 2, "owner": 3}.get((role or "").lower(), -1)


def authorize(*, role: Optional[str], email: Optional[str], machine: bool,
              agent_owner: Optional[str], agent_visibility: Optional[str],
              has_admin_grant: bool, owner_only: bool = False) -> Decision:
    """May this person run commands on this agent?

    - Machine credentials never run commands: a signed-in person must ask.
    - Viewers cannot run commands.
    - The agent's owner can control their own agent.
    - Shared agents (no owner, or visibility "team") are managed by admins and the owner.
    - Someone else's personal agent: only an admin or owner, and only with an explicit
      grant on that agent. Owner-only commands (usage, config) stay with the agent's owner.
    """
    if machine:
        return Decision(False, "sign_in_required", "Sign in as a person to run commands.")
    e = (email or "").strip().lower()
    rank = role_rank(role)
    if not e or rank < 0:
        return Decision(False, "no_access", "You do not have access to this workspace.")
    if rank == 0:
        return Decision(False, "viewer", "Viewers cannot run commands.")
    owner = (agent_owner or "").strip().lower() or None
    if owner and owner == e:
        return Decision(True, "agent_owner")
    shared = owner is None or (agent_visibility or "").lower() == "team"
    if shared:
        if rank >= 2:
            return Decision(True, "admin_shared")
        return Decision(False, "shared_admin_only", "Only workspace admins can run commands on a shared agent.")
    if rank >= 2 and has_admin_grant:
        if owner_only:
            return Decision(False, "owner_only", "Only the agent's owner can run this command.")
        return Decision(True, "admin_granted")
    return Decision(False, "not_your_agent", "You can run commands only on your own agents.")


def check_against_catalog(name: str, catalog: Optional[dict]) -> Decision:
    """With a published catalog, only commands the agent lists may run. Without one
    (the agent has not reported yet), only the universal commands."""
    n = canonical(name)
    if n in UNIVERSAL:
        if catalog:
            for c in catalog.get("commands", []):
                if c.get("name") == n and c.get("supported") is False:
                    return Decision(False, "unsupported", f"This agent does not support /{n}.")
        return Decision(True)
    if not catalog:
        return Decision(False, "unknown_command",
                        "This agent has not reported its commands yet. Run /help first.")
    for c in catalog.get("commands", []):
        if c.get("name") == name or str(c.get("name", "")).lower() == name.lower():
            if c.get("supported") is False:
                return Decision(False, "unsupported", f"/{name} only works in the agent's own terminal.")
            return Decision(True)
    return Decision(False, "unknown_command", f"This agent does not offer /{name}.")
