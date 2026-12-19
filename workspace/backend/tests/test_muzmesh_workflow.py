from tests.test_visibility import people, no_push, _bearer, _tok  # noqa: F401


def test_real_team_handoffs(client, workspace, people):
    base = "/v1/muzmesh/team"
    q = "?network=" + workspace["id"]
    assert client.get(base + q, headers=_tok(workspace)).status_code == 403
    key = client.post(base + q, headers=_bearer("mia", workspace),
                      json=dict(name="Launch", brief="An event")).json()["data"]["id"]
    revision = 1

    def read(user):
        return client.get(base + q, headers=_bearer(user, workspace)).json()["data"]["projects"]

    def edit(user, stage, op, text="", expected=200, **kwargs):
        nonlocal revision
        body = dict(revision=revision, action="work", work=dict(stage=stage, op=op, text=text, **kwargs))
        if op == "access":
            body = dict(revision=revision, action=op, value=text, email=kwargs["email"])
        r = client.patch(base + "/" + key + q, headers=_bearer(user, workspace), json=body)
        assert r.status_code == expected, r.text
        if r.status_code == 200:
            revision += 1

    adam = "adam@acme.test"
    assert not read("adam")
    edit("adam", "design", "comment", "test", 404)
    edit("mia", "design", "assign", email=adam, expected=422)
    edit("mia", "sales", "access", "member", email=adam)
    edit("mia", "sales", "access", "viewer", email="vic@acme.test")
    edit("vic", "sales", "comment", "no", 403)
    edit("mia", "design", "assign", email=adam, bot="designer")
    edit("adam", "marketing", "assign", email=adam, expected=403)
    edit("adam", "design", "approve", expected=422)
    edit("mia", "sales", "approve", expected=422)
    edit("mia", "sales", "save", "Founders")
    edit("mia", "sales", "approve")
    revision -= 1
    edit("adam", "design", "save", "stale", 409)
    revision += 1
    edit("mia", "design", "comment", "Visual?", email=adam)
    msg = read("adam")[0]["work"]["entries"][-1]["id"]
    edit("mia", "design", "answer", "no", 422, question=msg)
    edit("adam", "design", "answer", "Ready", question=msg)
    edit("adam", "design", "answer", "Again", 422, question=msg)
    edit("adam", "design", "save", "Orbit")
    edit("mia", "design", "approve", expected=403)
    edit("adam", "design", "approve")
    edit("mia", "development", "save", "too soon", 422)
    edit("mia", "marketing", "save", "Header")
    edit("mia", "marketing", "approve")
    edit("mia", "development", "save", "Page")
    edit("mia", "development", "approve")
    edit("mia", "launch", "return", "Try ripple", target="design")
    steps = read("adam")[0]["work"]["steps"]
    assert not steps["development"]["approved"] and steps["marketing"]["approved"]
    edit("mia", "launch", "approve", expected=422)
    edit("adam", "design", "approve", expected=422)
    edit("adam", "design", "save", "Ripple")
    edit("adam", "design", "approve")
    edit("mia", "development", "approve", expected=422)
    edit("mia", "development", "save", "Page")
    edit("mia", "development", "approve")
    edit("mia", "launch", "return", "Fix layout", target="development")
    edit("mia", "development", "approve", expected=422)
    edit("mia", "development", "save", "Page")
    edit("mia", "development", "approve")
    edit("mia", "launch", "approve")
    edit("mia", "launch", "return", "Undo", 403, target="design")
    assert all(x["approved"] for x in read("vic")[0]["work"]["steps"].values())
    edit("mia", "sales", "access", "remove", email=adam)
    assert not read("adam")
