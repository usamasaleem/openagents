"""Muzmesh Phase 13: concurrent edits merge or conflict, proposals, comments, privacy."""
import base64
import hashlib
import pytest

import app.access as access
from app.models import EventRecord, FileRecord, User, WorkspaceMembership

DOC = "# Plan\n\nintro\n\nmiddle\n\nend\n"


def _h(ws):
    return {"X-Workspace-Token": ws["token"]}


def _sha(text):
    return hashlib.sha256(text.encode()).hexdigest()


def _md(client, ws, text=DOC):
    r = client.post("/v1/files", data={"network": ws["id"]}, files={"file": ("plan.md", text.encode(), "text/markdown")}, headers=_h(ws))
    return r.json()["data"]["id"]


def _save(client, ws, fid, text, base, headers=None):
    return client.put(f"/v1/files/{fid}/content", headers=headers or _h(ws), json={"network": ws["id"], "content": text, "base_sha256": _sha(base)})


def _read(client, ws, fid):
    return client.get(f"/v1/files/{fid}", headers=_h(ws)).content.decode()


def _agent(client, ws, agent, text, name="spec.md"):
    client.post("/v1/join", json={"network": ws["id"], "agent_name": agent, "token": ws["token"]}, headers=_h(ws))
    r = client.post("/v1/files/base64", headers=_h(ws), json={
        "network": ws["id"], "filename": name, "content_base64": base64.b64encode(text.encode()).decode(),
        "content_type": "text/markdown", "source": f"openagents:{agent}", "channel_name": ws["channel"]["name"], "visibility": "inherit"})
    assert r.status_code == 200, r.text
    return r.json()["data"]


def _revs(client, ws, fid, headers=None):
    r = client.get(f"/v1/muzmesh/artifacts/files/{fid}/revisions", params={"network": ws["id"]}, headers=headers or _h(ws))
    return r


class TestPeopleEditingTogether:
    def test_two_saves_from_the_same_version_both_survive(self, client, workspace):
        fid = _md(client, workspace)
        _save(client, workspace, fid, DOC.replace("intro", "intro edited by Mia"), DOC)  # first save keeps the original as v1
        latest = _read(client, workspace, fid)
        r = _save(client, workspace, fid, DOC.replace("end", "end edited by Vic"), DOC)  # Vic opened the original
        assert r.status_code == 200, r.text and r.json()["data"]["merged"] is True
        assert r.json()["data"]["merged"] is True
        text = _read(client, workspace, fid)
        assert "intro edited by Mia" in text and "end edited by Vic" in text and latest != text

    def test_overlapping_saves_are_refused_with_a_diff_and_nothing_is_lost(self, client, workspace):
        fid = _md(client, workspace)
        _save(client, workspace, fid, DOC.replace("middle", "middle by Mia"), DOC)
        r = _save(client, workspace, fid, DOC.replace("middle", "middle by Vic"), DOC)
        assert r.status_code == 409
        assert "+middle by Vic" in r.json()["data"]["diff"] and "-middle by Mia" in r.json()["data"]["diff"]
        assert "middle by Mia" in _read(client, workspace, fid)

    def test_a_racing_writer_takes_the_next_number(self, client, db, workspace, monkeypatch):
        # Two writers computed the same next number; the second one retries instead of failing.
        from app.muzmesh.artifacts import revisions
        fid = _md(client, workspace)
        _save(client, workspace, fid, DOC.replace("intro", "one"), DOC)  # v1 original, v2
        record = db.get(FileRecord, fid)
        real = revisions._latest
        calls = {"n": 0}

        def stale(db_, file_id, any_status=False):
            calls["n"] += 1
            return None if calls["n"] <= 2 else real(db_, file_id, any_status)  # first look sees no history

        monkeypatch.setattr(revisions, "_latest", stale)
        rev = revisions.snapshot(db, record, b"three", "human:x@y")
        db.commit()
        assert rev.number == 3
        assert [r["number"] for r in _revs(client, workspace, fid).json()["data"]["revisions"]] == [3, 2, 1]


class TestAgentsEditingTogether:
    def test_stale_agent_edit_that_does_not_overlap_is_merged(self, client, workspace):
        _agent(client, workspace, "agent-alpha", DOC)
        _agent(client, workspace, "agent-beta", DOC.replace("intro", "intro by beta"))
        out = _agent(client, workspace, "agent-alpha", DOC.replace("end", "end by alpha"))  # alpha never saw beta's edit
        text = _read(client, workspace, out["id"])
        assert "intro by beta" in text and "end by alpha" in text
        assert _revs(client, workspace, out["id"]).json()["data"]["revisions"][0]["note"].startswith("merged with v")

    def test_overlapping_stale_edit_becomes_a_proposal_until_accepted(self, client, db, workspace):
        _agent(client, workspace, "agent-alpha", DOC)
        _agent(client, workspace, "agent-beta", DOC.replace("middle", "middle by beta"))
        out = _agent(client, workspace, "agent-alpha", DOC.replace("middle", "middle by alpha"))
        assert out["proposed"] is True and "not changed" in out["message"]
        fid = out["id"]
        assert "middle by beta" in _read(client, workspace, fid)
        notices = db.query(EventRecord).filter(EventRecord.metadata_["system_notice"].as_string() == "artifact_proposal").count()
        assert notices == 1
        revs = _revs(client, workspace, fid).json()["data"]["revisions"]
        proposal = revs[0]
        assert proposal["status"] == "proposed"
        # Restore can't be used to sneak a proposal in.
        url = f"/v1/muzmesh/artifacts/files/{fid}"
        body = {"network": workspace["id"], "revision_id": proposal["id"], "base_sha256": _sha(_read(client, workspace, fid))}
        assert client.post(f"{url}/restore", headers=_h(workspace), json=body).status_code == 400
        assert client.post(f"{url}/proposals/accept", headers=_h(workspace), json={**body, "base_sha256": _sha(DOC)}).status_code == 409
        assert client.post(f"{url}/proposals/accept", headers=_h(workspace), json=body).status_code == 200
        assert "middle by alpha" in _read(client, workspace, fid)
        statuses = {r["number"]: r["status"] for r in _revs(client, workspace, fid).json()["data"]["revisions"]}
        assert statuses[proposal["number"]] == "accepted"

    def test_rejecting_a_proposal_leaves_the_file(self, client, workspace):
        _agent(client, workspace, "agent-alpha", DOC)
        _agent(client, workspace, "agent-beta", DOC.replace("middle", "B"))
        out = _agent(client, workspace, "agent-alpha", DOC.replace("middle", "A"))
        proposal = _revs(client, workspace, out["id"]).json()["data"]["revisions"][0]
        r = client.post(f"/v1/muzmesh/artifacts/files/{out['id']}/proposals/reject", headers=_h(workspace),
                        json={"network": workspace["id"], "revision_id": proposal["id"]})
        assert r.json()["data"]["revision"]["status"] == "rejected"
        assert "B" in _read(client, workspace, out["id"]).split("\n")


class TestComments:
    def test_comment_on_a_passage_then_resolve(self, client, workspace):
        fid = _md(client, workspace)
        url = f"/v1/muzmesh/artifacts/files/{fid}/comments"
        c = client.post(url, headers=_h(workspace), json={"network": workspace["id"], "body": "Too vague", "quote": "intro"}).json()["data"]["comment"]
        assert c["quote"] == "intro" and c["resolvedAt"] is None
        assert client.post(url, headers=_h(workspace), json={"network": workspace["id"], "body": " "}).status_code == 400
        done = client.post(f"{url}/{c['id']}/resolve", headers=_h(workspace), json={"network": workspace["id"]}).json()["data"]["comment"]
        assert done["resolvedAt"]
        listed = client.get(url, params={"network": workspace["id"]}, headers=_h(workspace)).json()["data"]["comments"]
        assert [x["id"] for x in listed] == [c["id"]]


@pytest.fixture
def people(db, workspace, monkeypatch):
    mapping = {}
    for name in ("mia", "vic"):
        email = f"{name}@acme.test"
        user = User(email=email, display_name=name)
        db.add(user)
        db.flush()
        db.add(WorkspaceMembership(workspace_id=workspace["id"], user_id=user.id, role="member"))
        mapping[name] = {"email": email, "name": name, "email_verified": True, "uid": name, "sub": name}
    db.commit()
    monkeypatch.setattr(access, "verify_identity_claims", lambda tok: mapping.get(tok))
    return mapping


def _bearer(name, ws):
    return {"Authorization": f"Bearer {name}", **_h(ws)}


def test_private_files_stay_private_in_history_and_comments(client, workspace, people):
    mia, vic = _bearer("mia", workspace), _bearer("vic", workspace)
    r = client.post("/v1/files", data={"network": workspace["id"]}, files={"file": ("secret.md", b"s", "text/markdown")}, headers=mia)
    assert r.json()["data"]["visibility"] == "private", r.text
    fid = r.json()["data"]["id"]
    assert _revs(client, workspace, fid, mia).status_code == 200
    assert _revs(client, workspace, fid, vic).status_code == 404
    url = f"/v1/muzmesh/artifacts/files/{fid}/comments"
    assert client.post(url, headers=vic, json={"network": workspace["id"], "body": "peek"}).status_code == 404
    assert client.get(url, params={"network": workspace["id"]}, headers=vic).status_code == 404


def test_agents_with_different_owners_share_a_bare_filename(client, db, workspace):
    a = _agent(client, workspace, "agent-alpha", DOC)
    record = db.get(FileRecord, a["id"])
    record.filename = record.filename.replace("people/test@example.com/", "people/someone-else@example.com/")  # another owner's folder
    db.commit()
    b = _agent(client, workspace, "agent-gamma", DOC + "more\n")
    assert b["id"] == a["id"] and b["revised"] is True
