from tests.test_visibility import people, no_push, _bearer, _create_thread, _post  # noqa: F401
from tests.test_agent_request_sharing import private_agent, post, setting  # noqa: F401
from tests.test_muzmesh_execution import _add_device


def test_device_requires_address_and_consent(client, workspace, private_agent, db):
    node = _add_device(db, workspace, private_agent.owner_email, name="personal")
    private_agent.node_id = node.id
    db.commit()

    def targets(content):
        result = post(client, workspace, payload={"content": content, "message_type": "chat"})
        assert result.status_code == 200
        return result.json()["data"]["metadata"]["target_agents"]

    assert targets("@agent-alpha help") == ["__no_response__"]
    assert setting(client, workspace, "yes").status_code == 200
    assert targets("help") == ["__no_response__"]
    assert targets("@agent-alpha help") == ["agent-alpha"]
    node.owner_email = "adam@acme.test"
    db.commit()
    assert targets("@agent-alpha help") == ["__no_response__"]


def test_viewer_cannot_dispatch(client, workspace, people):
    _create_thread(client, workspace, name="team", by="mia", visibility="public")
    result = _post(client, workspace, channel="team", by="vic", content="@agent-alpha help",
                   headers=_bearer("vic", workspace))
    assert result.status_code in (401, 403)


def test_project_permissions_and_review(client, workspace, people, db):
    from app.models import Channel
    from sqlalchemy import select
    path = "/v1/muzmesh/team"
    query = "?network=" + workspace["id"]

    def read(who):
        return client.get(path + query, headers=_bearer(who, workspace)).json()["data"]

    def create(who):
        return client.post(path + query, headers=_bearer(who, workspace), json={"name": "Launch"})

    assert create("vic").status_code == 403
    key = create("mia").json()["data"]["id"]
    assert not read("adam")["projects"]

    def edit(who, revision, action, value, email="", status=200):
        response = client.patch(path + "/" + key + query, headers=_bearer(who, workspace),
                                json=dict(revision=revision, action=action, value=value, email=email))
        assert response.status_code == status

    edit("adam", 1, "notes", "hidden", status=404)
    edit("mia", 1, "access", "member", "vic@acme.test", 422)
    edit("mia", 1, "access", "viewer", "vic@acme.test")
    edit("vic", 2, "notes", "blocked", status=403)
    edit("mia", 2, "access", "member", "adam@acme.test")
    edit("adam", 3, "access", "remove", "vic@acme.test", 403)
    edit("adam", 3, "notes", "Brief")
    edit("mia", 3, "notes", "stale", status=409)
    edit("mia", 4, "task", "Design", "adam@acme.test")
    edit("mia", 5, "advance", "0", status=403)
    edit("adam", 5, "advance", "0")
    edit("adam", 6, "advance", "0", status=403)
    edit("mia", 6, "advance", "0")
    project = read("vic")["projects"][0]
    assert project["tasks"][0]["stage"] == "done" and project["notes"] == "Brief"
    assert len(project["activity"]) == 6
    _create_thread(client, workspace, name="shared", by="mia", visibility="public")
    channel = db.scalar(select(Channel).where(Channel.name == "shared"))
    edit("mia", 7, "link", str(channel.id))
    assert read("adam")["projects"][0]["threads"] == [str(channel.id)]
    channel.visibility = "private"
    db.commit()
    assert not read("adam")["projects"][0]["threads"]
    edit("mia", 8, "link", str(channel.id), status=404)
    edit("mia", 8, "access", "remove", "adam@acme.test")
    assert not read("adam")["projects"]


def test_sharing_requires_current_owner_and_matching_preview(client, workspace, people, db):
    from app.models import Channel
    from sqlalchemy import select
    path = "/v1/muzmesh/team/sharing?network=" + workspace["id"]
    for name in ("a", "b", "c", "dm:secret"):
        _create_thread(client, workspace, name=name, by="mia")
    mia = _bearer("mia", workspace)
    adam = _bearer("adam", workspace)
    assert client.get(path, headers=adam).json()["data"] == []
    assert client.get(path, headers=_bearer("vic", workspace)).status_code == 403
    rows = client.get(path, headers=mia).json()["data"]
    assert [r["name"] for r in rows] == ["a", "b", "c"]
    body = dict(audience="workspace", threads=rows[:2])
    assert client.post(path, headers=mia, json=body).status_code == 422
    body["confirm"] = True
    assert client.post(path, headers=adam, json=body).status_code == 409
    b = db.scalar(select(Channel).where(Channel.name == "b"))
    b.title = "changed"
    db.commit()
    assert client.post(path, headers=mia, json=body).status_code == 409
    assert db.scalar(select(Channel.visibility).where(Channel.name == "a")) == "private"
    body["threads"] = client.get(path, headers=mia).json()["data"][:2]
    assert client.post(path, headers=mia, json=body).json()["data"]["shared"] == 2
    assert client.post(path, headers=mia, json=body).status_code == 409
    assert set(db.scalars(select(Channel.name).where(Channel.visibility == "private"))) == {"c", "dm:secret"}
