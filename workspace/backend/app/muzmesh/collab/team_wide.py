"""`@agents` in a person's message asks every agent in the thread.

It goes through the same filters as naming them: agents the sender may not use
are already removed from `known_agents`, and a teammate's own device still needs
to be named explicitly (muzmesh/team/dispatch.py).
"""
import re

_TOKEN = re.compile(r"(?<![\w.@+-])@agents(?![\w@+-]|\.\w)", re.I)


def everyone(content: str, channel, known_agents: list) -> list | None:
    """The thread's agents, or None when the message doesn't ask for all of them."""
    text = re.sub(r"```[\s\S]*?```|`[^`]*`", "", content or "")
    if "agents" in known_agents or not _TOKEN.search(text):
        return None
    return [p.agent_name for p in channel.participants or [] if p.agent_name in known_agents]
