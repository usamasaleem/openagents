"""D6: only signed-in members may save the chain of command."""
from tests.test_visibility import people, _bearer, _tok  # noqa: F401

PATH = "/v1/muzmesh/org"


def _body(ws):
    return {"network": ws["id"], "units": {"sales": {"name": "Sales", "manager": "agent-alpha", "team": ["agent-alpha"]}}}


def test_member_saves_and_everyone_reads(client, workspace, people):
    q = "?network=" + workspace["id"]
    assert client.put(PATH + q, headers=_bearer("mia", workspace), json=_body(workspace)).status_code == 200
    data = client.get(PATH + q, headers=_tok(workspace)).json()["data"]
    assert data["units"]["sales"]["manager"] == "agent-alpha"


def test_machine_and_agent_tokens_cannot_save(client, workspace, people):
    q = "?network=" + workspace["id"]
    assert client.put(PATH + q, headers=_tok(workspace), json=_body(workspace)).status_code == 403
    agent = {**_tok(workspace), "X-Agent-Name": "agent-alpha"}
    assert client.put(PATH + q, headers=agent, json=_body(workspace)).status_code == 403
    assert client.put(PATH + q, headers=_bearer("vic", workspace), json=_body(workspace)).status_code == 403


def test_stale_revision_is_refused(client, workspace, people):
    """D2: departments live on the server; an edit based on an old copy gets 409."""
    q = "?network=" + workspace["id"]
    mia = _bearer("mia", workspace)
    assert client.get(PATH + q, headers=mia).json()["data"]["revision"] == 0
    first = client.put(PATH + q, headers=mia, json={**_body(workspace), "revision": 0})
    assert first.status_code == 200
    rev = first.json()["data"]["revision"]
    assert rev > 0 and client.get(PATH + q, headers=mia).json()["data"]["revision"] == rev
    stale = client.put(PATH + q, headers=mia, json={**_body(workspace), "revision": 0})
    assert stale.status_code == 409
    assert client.put(PATH + q, headers=mia, json={**_body(workspace), "revision": rev}).status_code == 200


def test_unit_order_is_kept(client, workspace, people):
    q = "?network=" + workspace["id"]
    units = {k: {"name": k.title(), "team": []} for k in ["dev", "sales", "design"]}
    body = {"network": workspace["id"], "units": units}
    assert client.put(PATH + q, headers=_bearer("mia", workspace), json=body).status_code == 200
    assert list(client.get(PATH + q, headers=_tok(workspace)).json()["data"]["units"]) == ["dev", "sales", "design"]


def test_a_bot_is_in_one_department_only(client, workspace, people):
    q = "?network=" + workspace["id"]
    units = {"a": {"name": "A", "team": ["agent-alpha"]}, "b": {"name": "B", "team": ["agent-alpha"]}}
    body = {"network": workspace["id"], "units": units}
    assert client.put(PATH + q, headers=_bearer("mia", workspace), json=body).status_code == 400
