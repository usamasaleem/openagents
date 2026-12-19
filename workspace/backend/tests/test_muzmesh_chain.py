"""Muzmesh: manager bots get their role, and their team is told who they report to."""
from types import SimpleNamespace

from app.muzmesh.chain import roles

UNITS = {"sales": {"name": "Sales", "manager": "outbound", "boss": "m@x.io", "boss_name": "Muzamil", "team": ["outbound", "scout"]}}


def _event(**metadata):
    return SimpleNamespace(type="workspace.message.posted", target="channel/general", metadata=dict(metadata))


def test_manager_and_member_roles():
    manager = roles.role_for(UNITS, "outbound")
    assert "MANAGER BOT of the Sales department" in manager and "@scout" in manager and "@outbound," not in manager
    assert "Muzamil" in manager and "Decision needed:" in manager and "Team digest" in manager
    member = roles.role_for(UNITS, "scout")
    assert "Your manager bot is @outbound" in member
    assert roles.role_for(UNITS, "stranger") is None
    assert roles.role_for({"dev": {"name": "Dev", "manager": None, "team": ["site"]}}, "site") is None


def test_roles_go_first_and_keep_other_instructions(monkeypatch):
    monkeypatch.setattr(roles.store, "load", lambda db, wid: UNITS)
    event = _event(thread_agent_instructions={"scout": "Format hint"})
    roles.add_roles(event, ["scout", "outbound", "__no_response__"], object(), SimpleNamespace(id="w"))
    blocks = event.metadata["thread_agent_instructions"]
    assert blocks["scout"].startswith("You are on the Sales team") and blocks["scout"].endswith("Format hint")
    assert blocks["outbound"].startswith("You are the MANAGER BOT")


def test_off_switch_and_missing_db(monkeypatch):
    event = _event()
    roles.add_roles(event, ["scout"], None, None)
    assert "thread_agent_instructions" not in event.metadata
    monkeypatch.setattr(roles.store, "load", lambda db, wid: UNITS)
    monkeypatch.setenv("MUZMESH_MANAGER_BOTS", "0")
    roles.add_roles(event, ["scout"], object(), SimpleNamespace(id="w"))
    assert "thread_agent_instructions" not in event.metadata
