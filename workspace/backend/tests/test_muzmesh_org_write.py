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
