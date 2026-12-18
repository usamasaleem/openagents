# Phase 10 · Collaborative workspace

Built 2026-12-18 on top of Phase 5. Audit: `docs/v2/baseline-audit.md`.

## What it does

- **Bounded dispatch** (agent messages in threads; the message is always shown, it just wakes nobody):
  - `MUZMESH_AGENT_CHAIN_LIMIT` (8): agent messages that may wake an agent after the last message from a person, routine or timer. One notice in the thread.
  - `MUZMESH_AGENT_FANOUT_LIMIT` (3): agents one agent message may wake.
  - `MUZMESH_OPEN_DELEGATION_LIMIT` (6): open handoffs in a thread.
  - The same handoff sent again while still open starts nothing.
  - `0` turns a limit off. Stop still ends agent-to-agent turns as before.
- **Delegations** (`GET /v1/muzmesh/collab/delegations?network=&channel=`): derived from messages, nothing stored. A handoff or an @mention that wakes another agent is a task; the reply with `in_reply_to` finishes it. Status: open, overdue (`MUZMESH_DELEGATION_DEADLINE_MINUTES`, 60, or the handoff's `deadline_minutes`), done, failed, cancelled (Stop), blocked (a limit).
- **`@agents`** asks every agent in the thread the sender may use. A teammate's own device still has to be named.
- **In the app:** Tasks button in the thread header, status under handoff cards, online teammates (table `muzmesh_presence`, migration 114).

## Limits of this phase

- Not enforced: per-task tool lists and token or cost budgets. Agents run on members' computers; the server can only decide whether to wake them.
- Workflow threads keep their own engine and `max_iterations`; the chain limit does not apply to them.
- `expected_output` and `deadline_minutes` on `workspace_handoff` need the updated connector on each computer. Everything else works with the current one.
- A task stays open if a runtime replies without `in_reply_to` or `status_kind`; it then shows as overdue.
- Verified by automated tests with three people and two agents. **Not yet verified with three real people.**

## Rollback

`muzmesh rollback` restores the previous release. The presence table is additive and can stay. To switch off only the limits, set the three limit variables to `0` in `~/MuzMesh/stable/env`.
