# OpenAgents 2.0: baseline audit

Date: 2026-12-18. Commit: `a22ceebf0` (also the running production release). Scope: the Phase 10 prerequisite in `ROADMAP.md` section 3.

## 1. Baseline tests

| Suite | Ran | Failed | Of which known | Note |
|---|---|---|---|---|
| Frontend (Vitest) | 1372 | 4 | 4 | Run on `92630c354`; the two later commits touch no frontend files. 11 baseline entries now pass |
| Backend (pytest) | 2783 | 23 | 23 | On `a22ceebf0` |
| Connector (node --test) | 3841 | 2 | 1 | The other is `packed tarball carries ws`: this worktree has no `ws` installed |

- `tests/test_thread_fork.py::test_fork_copies_settings_agents_and_history` is flaky (passed 2 of 4 runs alone). It compares event order by timestamp. Not yet in the baseline's `flaky` list.
- A connector run without `node_modules` shows 29 extra OpenWorker failures (`Cannot find module 'ws'`). With the module on `NODE_PATH` that file passes 31/31.
- Not run: end-to-end browser tests, load tests, a real multi-person session.

## 2. What already exists

Paths are under `workspace/` unless noted. "Flag off" means the environment variable is unset in production.

### Phase 10: collaboration

| Requirement | State | Evidence |
|---|---|---|
| Shared and private threads, participants | Exists | `backend/app/models.py` `Channel`, `ChannelMember`, `ChannelHumanMember`; `services/visibility.py`; `muzmesh/team/` |
| Agent and human mentions, replies, reactions | Exists | `mods/workspace_mod.py` `_extract_mentions`, `_conversation_targets`; `frontend/components/chat/composer-mention-menu.tsx` |
| Ordinary human messages don't wake every agent | Exists | `_conversation_targets`; `target_agents = ["__no_response__"]` |
| Agent handoff | Partial | Connector tool `workspace_handoff` (`packages/agent-connector/src/tools-v11/presence-handoff.js`), `frontend/lib/handoff.ts`, `handoff-card.tsx`. A message only: no status, parent or deadline |
| Delegation from outside | Exists | `routers/mcp.py` `delegate_task` |
| Bounded dispatch | **Gap** | See 3.1 |
| Duplicate delivery starts no duplicate work | Partial | `idempotency_key` on `POST /v1/events`; the connector sends it for safe retries |
| Stop | Exists, per thread | `_agent_chat_stopped` |
| Approvals | Exists | `ApprovalRequest`, `ApprovalPolicy`, `services/approvals.py`, `approval-card.tsx` |
| Agent access rules, device consent | Exists | `AgentGrant`, `services/access_model.py`, `muzmesh/team/dispatch.py` |
| Agent presence | Exists | Heartbeat on `WorkspaceMember` |
| Human presence in the browser | Not found | No online or typing state for people |
| Per-thread agent instructions and review order | Built, flag off | `THREAD_COLLABORATION_ENABLED` |
| Automatic continuation (max 6) and reviewer handoff | Built, flags off | `COMPLETION_ROUTING_ENABLED`, `AUTOMATIC_REVIEW_HANDOFF_ENABLED`. Continuation needs a routing decision; production has no routing model |

### Phases 11 to 15

| Area | Exists | Missing |
|---|---|---|
| 11 Rich responses | Markdown, GFM tables, code, Mermaid (`securityLevel: "strict"`), files, approval and handoff cards | Structured block contract, metrics, charts, progress, forms. No chart or schema library installed |
| 12 Artifacts | File artifacts and panel, HTML preview (`sandbox="allow-scripts"`), published web projects with CSP, live previews, pin to thread, share links, drawn annotations | Revision history (content is overwritten), React preview, network limits on inline HTML preview |
| 13 Collaborative editing | Text save with `base_sha256`, conflict dialog (`routers/files.py` `PUT /files/{id}/content`) | Revisions, saved comments, review and publish states |
| 14 Autonomy | Routines, timers, watches, approval policies, workflows with gates and `max_iterations` | Budgets, quiet hours, global stop, job leases and retries. Offline behaviour of routines not checked |
| 15 Release | Backups with tested restore, CI regression gate, deploy and rollback (`muzmesh/ops/muzmesh-ctl`) | Per-workspace feature flags, load test |

## 3. Findings

### 3.1 Two agents can wake each other without limit (confirmed)

In a thread with two agents, an agent message that opens with `@other` wakes that agent. The DM loop guard (`services/dm_loop_guard.py`) covers direct messages only, not threads. Production has no routing model, so nothing else judges when to stop.

Reproduced on `a22ceebf0` with a temporary test (removed afterwards): 40 alternating agent messages, 40 wake-ups. Today the only limit is a person pressing Stop. This can use up subscription limits unattended.

### 3.2 Hardening items (not confirmed as exploitable)

- `frontend/components/files/file-preview-body.tsx` renders HTML with `sandbox="allow-scripts allow-same-origin"`. The file endpoint sends HTML as an attachment, so it should not execute there. The `strategy === 'url'` path was not traced. Dropping `allow-same-origin` removes the risk.
- The web app sets no Content-Security-Policy, so inline HTML previews (`artifact-body.tsx`) can make network requests. They cannot read the app's session (opaque origin).

### 3.3 Differences from the roadmap's proposed model

- There is no `Run` entity. Agents run on members' machines; the server sees messages, status and heartbeats.
- Events have no sequence number or schema version; order is `(timestamp, id)`. Do not rewrite this for Phase 10.
- Token budgets cannot be enforced by the server for subscription agents. Depth, fan-out and deadlines can.

## 4. OpenBot audit

Repository `CopilotKit/OpenBot`, commit `358da01426a652744d6befd79bc988e054fc9b2f` (2026-12-18). Read through the GitHub API; nothing cloned or run.

**Licensing.** The template is MIT. It runs on CopilotKit Intelligence, which is separately licensed: a free licence for personal laptop use, a trial for evaluation, and a paid licence for production. That rules out the runtime under the no-paid-subscription rule. Stack: Bun, Vite, TanStack Router and Query (ours is Next 16).

Read: `LICENSE`, README licensing sections, `.env.example`, three `package.json` files, imports of five components. **Not audited:** transitive dependency licences and per-package notices. Required before copying any code.

| Candidate | Path | Depends on | Effort to port | Decision |
|---|---|---|---|---|
| Group conversation UI | `app/src/components/channels/` | CopilotKit core and Intelligence | High | Reject |
| Identities and mentions | `app/src/lib/slack/mentions.ts` and agent libs | Their data model | No gain | Reject; ours exists |
| Handoffs | `components/agents/handoff-panel.tsx` | React Query, their API | High | Reference only |
| Approvals | `components/approvals/inline-approval.tsx` | `@copilotkit/react-core` | High | Reject; ours exists |
| Artifact card and viewer | `components/artifacts/` | TanStack, their API | High | Reference only (Phase 12) |
| Artifact comments | `components/artifacts/comments/` | TanStack, their API | Medium to high | Reference only (Phase 13) |
| AG-UI adapters | `agent-*/` | `@ag-ui/*` | Medium | Not now |
| Intelligence backend | separate product | Licence | n/a | Exclude |

Maintenance risk of porting is high: the repository changes daily and is tied to its own backend. Nothing is imported, so no proof of concept was run.
