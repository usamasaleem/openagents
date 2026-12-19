# Phase 10 plan: collaborative workspace

Status: **proposed, waiting for owner approval.** Basis: `baseline-audit.md`. Most of Phase 10 exists; this covers the gaps. No new dependency, no paid service, no auth change, no connector release, no migration.

## M1. Bound agent-to-agent chains (first, smallest)

- New `workspace/backend/app/muzmesh/collab/guard.py`: count agent messages that woke an agent in this thread since the last message from a person.
- At the limit, store and show the message as usual but wake nobody (`target_agents = ["__no_response__"]`, `loop_guard = "agent_chain"`) and post one notice. Any message from a person resets the count. Same behaviour as the DM loop guard.
- One hook in `mods/workspace_mod.py` where `target_agents` is set; record it in `muzmesh/CUSTOMIZATIONS.md`.
- `MUZMESH_AGENT_CHAIN_LIMIT`, default 8, `0` turns it off.
- Fan-out: cap agents woken by one agent message at 3.
- Tests `tests/test_muzmesh_collab.py`: ping-pong stops at the limit, a person resets it, other threads unaffected, stop still wins.
- Rollback: set the limit to `0`.

## M2. Delegation status and task tree

- A delegation is the existing handoff message. State is derived from events: `open` until the target replies with `in_reply_to` that message, `done` after, `cancelled` if the thread was stopped later, `overdue` past a deadline. No new table.
- `collab/delegations.py` and `GET /v1/muzmesh/delegations?network=&channel=`, using the same read permission as the thread's messages.
- Frontend `workspace/frontend/muzmesh/collab/`: status on the handoff card and a task list for the thread.
- To verify first: every runtime in use sends `in_reply_to` on replies.
- Add a table (migration 114) only if Phase 14 needs deadlines enforced in the background.

## M3. Team items (when a second person is active)

Human presence, and the acceptance run with three people and two agents. Both need real teammates signed in.

## Acceptance criteria

| Criterion | Covered by |
|---|---|
| Three people and two agents in a shared thread | Features exist; verification is M3 |
| A mention routes once | Exists; add a test in M1 |
| Handoffs return results to the parent | M2 |
| No cross-workspace access | Exists (upstream tests); add one for the new endpoint |
| Cancel stops dispatch; offline shows | Exists; M1 and M2 tests |
| Private chats, model choice, local execution keep working | Full suite |

## Risks

- A limit that is too low interrupts real multi-step work. It is one setting.
- `workspace_mod.py` is upstream's most active routing file; keep the hook to one line.
- Token and cost budgets are not enforceable (audit 3.3).

## Later phases, direction only

Phase 11 needs no new runtime: a fenced `openagents-ui` JSON block rendered by the existing Markdown pipeline, with unknown blocks shown as code. Open question: how agents learn the format without a connector update on every machine.
