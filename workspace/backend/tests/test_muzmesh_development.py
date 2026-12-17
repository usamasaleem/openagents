from tests.test_visibility import people, no_push, _bearer  # noqa: F401
from tests.test_muzmesh_execution import _add_device


def test_report_requires_owner_and_forbids_parameters(client, workspace, db, people):
    node = _add_device(db, workspace, "mia@acme.test", name="laptop")
    db.commit()
    path = f"/v1/nodes/{node.id}/commands"
    body = {"action": "development_report"}
    owner = _bearer("mia", workspace)
    machine = {"X-Workspace-Token": node.token}
    for caller in (machine, _bearer("adam", workspace), _bearer("vic", workspace)):
        assert client.post(path, json=body, headers=caller).status_code == 403
    for arg in ("path", "shell", "repo"):
        assert client.post(path, json={**body, "args": {arg: "ignored"}}, headers=owner).status_code == 400
    cmd = client.post(path, json=body, headers=owner).json()["data"]["commandId"]
    result = {"ok": True, "data": {"branch": "feature"}}
    assert client.post(f"/v1/nodes/commands/{cmd}/result", json=result, headers=machine).status_code == 200
    url = f"{path}/{cmd}"
    assert client.get(url, headers=owner).json()["data"]["result"]["data"] == result["data"]
    assert "feature" not in client.get(url, headers=machine).text
    assert "feature" not in client.get(path, headers=machine).text
    assert client.get(url, headers=_bearer("adam", workspace)).status_code == 403
