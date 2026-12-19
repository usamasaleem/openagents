"""Who answers an unaddressed message when there is no routing model (Muzmesh).

MUZMESH_DEFAULT_AGENT names one agent, or several in order of preference,
separated by commas. The first one that can be reached in the thread answers.
Unset, the sender is asked to choose, as before.
"""
import os


def default_agent(candidates):
    for name in os.environ.get("MUZMESH_DEFAULT_AGENT", "").split(","):
        if name.strip() in candidates:
            return name.strip()
    return None
