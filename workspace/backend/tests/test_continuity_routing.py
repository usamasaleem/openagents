"""With no routing model (subscription-only setups), a follow-up continues the sender's own
conversation with the one agent that answered them; everything else still asks."""
import time
import pytest
from app.config import config
from app.models import EventRecord
from tests.test_issues import two_members, _bearer  # noqa: F401
from tests.test_visibility import no_push  # noqa: F401
from tests.test_routing_choice import thread  # noqa: F401  (two humans, two agents, router disabled)


def seed(db, ws, thread, n, source, content, ts, sender=None, targets=None):
    payload = {'content': content}
    if sender:
        payload['sender_email'] = sender
    db.add(EventRecord(id=f'seed-{n}', network_id=ws['id'], type='workspace.message.posted',
                       source=source, target=f'channel/{thread.name}', visibility='channel',
                       timestamp=ts, payload=payload, metadata_={'target_agents': targets} if targets else {}))
    db.commit()


def send(client, ws, thread, user='ann', content='and what about the tests?'):
    r = client.post('/v1/events', headers=_bearer(user), json={
        'network': ws['id'], 'type': 'workspace.message.posted', 'source': 'human:spoof',
        'target': f'channel/{thread.name}', 'payload': {'content': content}, 'metadata': {}})
    assert r.status_code == 200, r.text
    return r.json()['data']


def now_ms():
    return int(time.time() * 1000)


def test_follow_up_goes_to_the_one_agent_that_answered_the_sender(client, workspace, thread, db):
    t = now_ms()
    seed(db, workspace, thread, 1, 'human:ann@acme.test', 'review the OAuth flow', t - 300000, sender='ann@acme.test')
    seed(db, workspace, thread, 2, 'openagents:agent-alpha', 'Reviewed, two issues found.', t - 200000)
    data = send(client, workspace, thread)
    assert data['metadata']['target_agents'] == ['agent-alpha']
    assert data['metadata'].get('routing_decision') == 'continuity'
    assert 'routing_choice' not in data['metadata']


def test_another_person_does_not_inherit_the_conversation(client, workspace, thread, db):
    t = now_ms()
    seed(db, workspace, thread, 1, 'human:ann@acme.test', 'review the OAuth flow', t - 300000, sender='ann@acme.test')
    seed(db, workspace, thread, 2, 'openagents:agent-alpha', 'Reviewed.', t - 200000)
    data = send(client, workspace, thread, user='ben')
    assert data['metadata']['target_agents'] == ['__no_response__']
    assert data['metadata']['routing_choice']['status'] == 'pending'


def test_two_agents_answered_so_it_asks_instead_of_guessing(client, workspace, thread, db):
    t = now_ms()
    seed(db, workspace, thread, 1, 'human:ann@acme.test', 'review it', t - 300000, sender='ann@acme.test')
    seed(db, workspace, thread, 2, 'openagents:agent-alpha', 'Done.', t - 250000)
    seed(db, workspace, thread, 3, 'openagents:agent-beta', 'Also done.', t - 200000)
    data = send(client, workspace, thread)
    assert data['metadata']['routing_choice']['status'] == 'pending'


def test_stale_conversation_asks(client, workspace, thread, db):
    t = now_ms()
    seed(db, workspace, thread, 1, 'human:ann@acme.test', 'review it', t - 4 * 3600000, sender='ann@acme.test')
    seed(db, workspace, thread, 2, 'openagents:agent-alpha', 'Done.', t - 4 * 3600000 + 1000)
    data = send(client, workspace, thread)
    assert data['metadata']['routing_choice']['status'] == 'pending'


def test_no_history_asks(client, workspace, thread):
    data = send(client, workspace, thread)
    assert data['metadata']['routing_choice']['status'] == 'pending'


def test_an_explicit_mention_still_wins(client, workspace, thread, db):
    t = now_ms()
    seed(db, workspace, thread, 1, 'human:ann@acme.test', 'review it', t - 300000, sender='ann@acme.test')
    seed(db, workspace, thread, 2, 'openagents:agent-alpha', 'Done.', t - 200000)
    data = send(client, workspace, thread, content='@agent-beta please double check')
    assert data['metadata']['target_agents'] == ['agent-beta']


def test_enabled_without_a_key_behaves_the_same(client, workspace, thread, db, monkeypatch):
    monkeypatch.setattr(config, 'ROUTER_LLM_ENABLED', True)
    monkeypatch.setattr('app.mods.workspace_mod._routing_model_configured', lambda: False)
    t = now_ms()
    seed(db, workspace, thread, 1, 'human:ann@acme.test', 'review it', t - 300000, sender='ann@acme.test')
    seed(db, workspace, thread, 2, 'openagents:agent-alpha', 'Done.', t - 200000)
    data = send(client, workspace, thread)
    assert data['metadata']['target_agents'] == ['agent-alpha']


def test_a_default_agent_answers_instead_of_asking(client, workspace, thread, monkeypatch):
    monkeypatch.setenv('MUZMESH_DEFAULT_AGENT', 'not-in-thread, agent-beta')
    data = send(client, workspace, thread)
    assert data['metadata']['target_agents'] == ['agent-beta']
    assert data['metadata']['routing_decision'] == 'default'
    assert 'routing_choice' not in data['metadata']


def test_a_conversation_under_way_beats_the_default(client, workspace, thread, db, monkeypatch):
    monkeypatch.setenv('MUZMESH_DEFAULT_AGENT', 'agent-beta')
    t = now_ms()
    seed(db, workspace, thread, 1, 'human:ann@acme.test', 'review it', t - 300000, sender='ann@acme.test')
    seed(db, workspace, thread, 2, 'openagents:agent-alpha', 'Done.', t - 200000)
    assert send(client, workspace, thread)['metadata']['target_agents'] == ['agent-alpha']
