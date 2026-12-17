"""Additional consent boundary for human chat in ordinary team threads."""
from app.models import Node


def requested_device(db, member, sender, content):
    if not member.node_id:
        return True
    device = db.get(Node, member.node_id)
    owner = (member.owner_email or "").strip().lower()
    if not device or not owner or owner != (device.owner_email or "").strip().lower() or not sender:
        return False
    from app.mods.workspace_mod import _extract_mentions
    return owner == sender.lower() or bool(_extract_mentions(content, [member.agent_name]))
