from tests.test_visibility import people, no_push, _bearer, _create_thread  # noqa: F401

TEAM = "/v1/muzmesh/team"
BIZ = "/v1/muzmesh/business"


def _q(workspace):
    return "?network=" + workspace["id"]


def _project(client, workspace):
    q = _q(workspace)
    key = client.post(TEAM + q, headers=_bearer("mia", workspace), json={"name": "Clients"}).json()["data"]["id"]
    for revision, (role, email) in enumerate([("member", "adam@acme.test"), ("viewer", "vic@acme.test")], start=1):
        r = client.patch(f"{TEAM}/{key}{q}", headers=_bearer("mia", workspace),
                         json=dict(revision=revision, action="access", value=role, email=email))
        assert r.status_code == 200
    return key


def test_records_follow_project_membership_and_owner_approval(client, workspace, people):
    q = _q(workspace)
    project = _project(client, workspace)

    def read(who):
        return client.get(BIZ + q, headers=_bearer(who, workspace)).json()["data"]

    def create(who, **extra):
        return client.post(BIZ + q, headers=_bearer(who, workspace),
                           json={"project": project, "module": "sales", "title": "Acme bakery", **extra})

    def edit(who, key, revision, status=200, **body):
        r = client.patch(f"{BIZ}/{key}{q}", headers=_bearer(who, workspace), json=dict(revision=revision, **body))
        assert r.status_code == status, r.text

    assert create("vic").status_code == 403
    assert create("adam", assignee="vic@acme.test").status_code == 422
    assert create("adam", due="soon").status_code == 422
    key = create("adam", assignee="adam@acme.test", due="2020-01-01").json()["data"]["id"]
    rec = read("vic")["records"][0]
    assert rec["stage"] == "lead" and rec["role"] == "viewer" and rec["assignee"] == "adam@acme.test"

    edit("vic", key, 1, 403, action="feedback", value="nope")
    edit("adam", key, 1, action="edit", details="Owner wants a booking page",
         links=["https://acme.example"])
    edit("adam", key, 1, 409, action="feedback", value="stale")
    edit("adam", key, 2, 422, action="edit", links=["javascript:alert(1)"])
    edit("adam", key, 2, action="stage", value="review")
    # A member cannot approve their own work past review; "lost" is always allowed.
    edit("adam", key, 3, 403, action="stage", value="contacted")
    edit("mia", key, 3, action="stage", value="contacted")
    edit("adam", key, 4, action="feedback", value="Client liked the draft")
    rec = read("adam")["records"][0]
    assert rec["stage"] == "contacted" and rec["links"] == ["https://acme.example"]
    assert rec["feedback"][0]["text"] == "Client liked the draft"
    assert [h["action"] for h in rec["history"]][:3] == ["feedback", "stage", "stage"]

    # A workspace admin outside a project gets no implicit reach into it.
    other = client.post(TEAM + q, headers=_bearer("mia", workspace), json={"name": "Private"}).json()["data"]["id"]
    hidden = client.post(BIZ + q, headers=_bearer("mia", workspace),
                         json={"project": other, "module": "sales", "title": "Secret lead"}).json()["data"]["id"]
    assert [r["title"] for r in read("adam")["records"]] == ["Acme bakery"]
    edit("adam", hidden, 1, 404, action="feedback", value="peek")
    assert client.post(BIZ + q, headers=_bearer("adam", workspace),
                       json={"project": other, "module": "sales", "title": "x"}).status_code == 404
    # Only the project owner deletes.
    assert client.delete(f"{BIZ}/{key}{q}&revision=5", headers=_bearer("adam", workspace)).status_code == 403


def test_linked_threads_respect_thread_visibility(client, workspace, people, db):
    from app.models import Channel
    from sqlalchemy import select
    q = _q(workspace)
    project = _project(client, workspace)
    key = client.post(BIZ + q, headers=_bearer("mia", workspace),
                      json={"project": project, "module": "design", "title": "Logo"}).json()["data"]["id"]
    _create_thread(client, workspace, name="draft", by="mia", visibility="private")
    r = client.patch(f"{BIZ}/{key}{q}", headers=_bearer("adam", workspace),
                     json=dict(revision=1, action="link", value="draft"))
    assert r.status_code == 404  # adam cannot see mia's private thread, so cannot link it
    r = client.patch(f"{BIZ}/{key}{q}", headers=_bearer("mia", workspace),
                     json=dict(revision=1, action="link", value="draft"))
    assert r.status_code == 200

    def threads(who):
        return client.get(BIZ + q, headers=_bearer(who, workspace)).json()["data"]["records"][0]["threads"]

    assert [t["name"] for t in threads("mia")] == ["draft"]
    assert threads("adam") == []
    channel = db.scalar(select(Channel).where(Channel.name == "draft"))
    channel.visibility = "public"
    db.commit()
    assert [t["name"] for t in threads("adam")] == ["draft"]


def test_report_counts_only_own_projects(client, workspace, people):
    q = _q(workspace)
    project = _project(client, workspace)
    key = client.post(BIZ + q, headers=_bearer("adam", workspace),
                      json={"project": project, "module": "marketing", "title": "Launch post",
                            "assignee": "adam@acme.test", "due": "2020-01-01"}).json()["data"]["id"]
    client.patch(f"{BIZ}/{key}{q}", headers=_bearer("adam", workspace),
                 json=dict(revision=1, action="stage", value="review"))
    mia = client.get(BIZ + "/report" + q, headers=_bearer("mia", workspace)).json()["data"]
    assert mia["projects"][0]["stages"] == {"marketing": {"review": 1}}
    assert mia["allocation"] == {"adam@acme.test": 1}
    assert [a["title"] for a in mia["approvals"]] == ["Launch post"]
    assert mia["overdue"][0]["title"] == "Launch post"
    adam = client.get(BIZ + "/report" + q, headers=_bearer("adam", workspace)).json()["data"]
    assert adam["approvals"] == []  # only the project owner approves
    # Delete is owner-only and needs the current revision.
    assert client.delete(f"{BIZ}/{key}{q}&revision=1", headers=_bearer("mia", workspace)).status_code == 409
    assert client.delete(f"{BIZ}/{key}{q}&revision=2", headers=_bearer("mia", workspace)).status_code == 200
    assert client.get(BIZ + q, headers=_bearer("mia", workspace)).json()["data"]["records"] == []
