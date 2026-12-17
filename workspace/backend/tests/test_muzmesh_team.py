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
