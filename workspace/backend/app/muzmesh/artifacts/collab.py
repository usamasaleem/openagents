# -*- coding: utf-8 -*-
"""Writers who started from an older version: merge, or keep their edit aside.

- A person's save (PUT content) with an old base merges when the changes don't
  overlap; otherwise it is refused with a diff and their draft stays with them.
- An agent rewriting a file someone else changed since its own last version is
  merged the same way; on overlap its edit is saved as a *proposed* version, the
  file is left alone, and the thread is told. A person accepts or rejects it.
Nothing newer is ever overwritten without someone choosing to.
"""
from app.muzmesh.artifacts import revisions
from app.muzmesh.artifacts.merge import merge3, unified


def _text(data: bytes) -> str | None:
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError:
        return None


def merge_stale_save(db, record, base_sha: str, current: bytes, mine: bytes):
    """(merged bytes, None) or (None, conflict details) for a save from an old base."""
    base = revisions.by_sha(db, record.id, base_sha)
    base_text, current_text, mine_text = (_text(revisions.read(base)) if base else None), _text(current), _text(mine)
    if base is None or None in (base_text, current_text, mine_text):
        return None, {"conflict": True, "merged": False}
    result = merge3(base_text, current_text, mine_text)
    if result.text is not None:
        return result.text.encode("utf-8"), None
    return None, {"conflict": True, "merged": False, "base_revision": base.number,
                  "diff": unified(current_text, mine_text, "latest", "yours")}


def agent_write(db, record, author: str, current: bytes, mine: bytes):
    """What to do with an agent's rewrite: ("write", bytes, note) or ("propose", base_rev, diff)."""
    if not revisions.is_text(record.content_type):
        return "write", mine, None
    own = revisions.last_by(db, record.id, author)
    latest = revisions.head(db, record.id)
    if own is None or latest is None or own.id == latest.id:
        return "write", mine, None  # nothing newer from anyone else since this agent's version
    base_text, current_text, mine_text = _text(revisions.read(own)), _text(current), _text(mine)
    if None in (base_text, current_text, mine_text):
        return "write", mine, None
    result = merge3(base_text, current_text, mine_text)
    if result.text is not None:
        return "write", result.text.encode("utf-8"), f"merged with v{latest.number}"
    return "propose", own, unified(current_text, mine_text, f"v{latest.number}", "proposed")
