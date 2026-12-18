"""Muzmesh: file revisions, revising in place, restore."""
import base64
import hashlib

from app.models import FileRecord


def _h(ws):
    return {"X-Workspace-Token": ws["token"]}


def _agent_write(client, ws, agent, name, text, channel=None, content_type="text/html"):
    r = client.post("/v1/files/base64", headers=_h(ws), json={
        "network": ws["id"], "filename": name, "content_base64": base64.b64encode(text.encode()).decode(),
        "content_type": content_type, "source": f"openagents:{agent}", "channel_name": channel or ws["channel"]["name"],
        "visibility": "inherit"})
    assert r.status_code == 200, r.text
    return r.json()["data"]


def _revisions(client, ws, file_id):
    r = client.get(f"/v1/muzmesh/artifacts/files/{file_id}/revisions", params={"network": ws["id"]}, headers=_h(ws))
    assert r.status_code == 200, r.text
    return r.json()["data"]["revisions"]


def _content(client, ws, file_id):
    return client.get(f"/v1/files/{file_id}", headers=_h(ws)).content.decode()


def test_second_agent_revises_the_same_file_with_history(client, db, workspace):
    client.post("/v1/join", json={"network": workspace["id"], "agent_name": "agent-beta", "token": workspace["token"]}, headers=_h(workspace))
    first = _agent_write(client, workspace, "agent-alpha", "calc.html", "<p>v1</p>")
    second = _agent_write(client, workspace, "agent-beta", "calc.html", "<p>v2</p>")
    assert second["id"] == first["id"] and second["revised"] is True
    assert db.query(FileRecord).filter(FileRecord.filename == first["filename"], FileRecord.status == "active").count() == 1
    assert _content(client, workspace, first["id"]) == "<p>v2</p>"
    revs = _revisions(client, workspace, first["id"])
    assert [r["number"] for r in revs] == [2, 1]
    assert revs[0]["author"] == "openagents:agent-beta" and revs[0]["parentId"] == revs[1]["id"]
    assert revs[1]["note"] == "original" and revs[1]["sha256"] == hashlib.sha256(b"<p>v1</p>").hexdigest()


def test_other_threads_and_types_still_get_new_files(client, workspace):
    first = _agent_write(client, workspace, "agent-alpha", "notes.md", "a", content_type="text/markdown")
    assert _agent_write(client, workspace, "agent-alpha", "notes.md", "b", channel="other-thread", content_type="text/markdown")["id"] != first["id"]
    assert _agent_write(client, workspace, "agent-alpha", "notes.md", "c", content_type="text/plain")["id"] != first["id"]


def test_switch_off_keeps_old_behaviour(client, workspace, monkeypatch):
    monkeypatch.setenv("MUZMESH_ARTIFACT_REVISE", "0")
    first = _agent_write(client, workspace, "agent-alpha", "a.html", "1")
    assert _agent_write(client, workspace, "agent-alpha", "a.html", "2")["id"] != first["id"]


def test_restore_reverts_as_a_new_revision_and_rejects_stale(client, workspace):
    f = _agent_write(client, workspace, "agent-alpha", "doc.html", "one")
    _agent_write(client, workspace, "agent-alpha", "doc.html", "two")
    original = _revisions(client, workspace, f["id"])[-1]
    url = f"/v1/muzmesh/artifacts/files/{f['id']}/restore"
    stale = client.post(url, headers=_h(workspace), json={"network": workspace["id"], "revision_id": original["id"],
                                                          "base_sha256": hashlib.sha256(b"one").hexdigest()})
    assert stale.status_code == 409
    ok = client.post(url, headers=_h(workspace), json={"network": workspace["id"], "revision_id": original["id"],
                                                       "base_sha256": hashlib.sha256(b"two").hexdigest()})
    assert ok.status_code == 200, ok.text
    assert _content(client, workspace, f["id"]) == "one"
    revs = _revisions(client, workspace, f["id"])
    assert [r["number"] for r in revs] == [3, 2, 1] and revs[0]["note"] == "restored revision 1"
    old = client.get(f"/v1/muzmesh/artifacts/files/{f['id']}/revisions/{revs[1]['id']}", params={"network": workspace["id"]}, headers=_h(workspace))
    assert base64.b64decode(old.json()["data"]["contentBase64"]) == b"two"


def test_editing_markdown_keeps_the_original(client, workspace):
    up = client.post("/v1/files", data={"network": workspace["id"]}, files={"file": ("n.md", b"first", "text/markdown")}, headers=_h(workspace))
    file_id = up.json()["data"]["id"]
    assert client.put(f"/v1/files/{file_id}/content", headers=_h(workspace), json={"network": workspace["id"], "content": "second"}).status_code == 200
    revs = _revisions(client, workspace, file_id)
    assert [(r["number"], r["note"]) for r in revs] == [(2, None), (1, "original")]


def test_unknown_or_foreign_files_are_not_found(client, workspace):
    assert client.get("/v1/muzmesh/artifacts/files/nope/revisions", params={"network": workspace["id"]}, headers=_h(workspace)).status_code == 404
    f = _agent_write(client, workspace, "agent-alpha", "x.html", "x")
    assert client.get(f"/v1/muzmesh/artifacts/files/{f['id']}/revisions", params={"network": workspace["id"]}).status_code == 401


def test_downloads_carry_a_sandbox_policy(client, workspace):
    f = _agent_write(client, workspace, "agent-alpha", "evil.html", "<script>alert(1)</script>")
    r = client.get(f"/v1/files/{f['id']}", headers=_h(workspace))
    assert r.headers["content-security-policy"] == "sandbox"
    assert r.headers["content-disposition"].startswith("attachment")


def test_a_later_write_matches_despite_the_time_stamp(client, db, workspace):
    first = _agent_write(client, workspace, "agent-alpha", "report_q4.md", "old", content_type="text/markdown")
    record = db.get(FileRecord, first["id"])
    folder, _, name = record.filename.rpartition("/")
    record.filename = f"{folder}/20200101_000000_{name.split('_', 2)[2]}"  # written long ago
    db.commit()
    again = _agent_write(client, workspace, "agent-alpha", "report_q4.md", "new", content_type="text/markdown")
    assert again["id"] == first["id"] and again["revised"] is True
    # Same name in another folder, or a name that merely ends the same, is a different file.
    assert _agent_write(client, workspace, "agent-alpha", "q4.md", "x", content_type="text/markdown")["id"] != first["id"]
