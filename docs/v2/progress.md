# OpenAgents 2.0 progress

## 2026-12-18: Phase 15 release gates

- Done: regression (0 new failures), end-to-end release test, security review, load test (3 people + 6 agents, 0 errors, p95 under 85 ms), backup restore and migration rollback on a copy of production, feature switches verified, admin/user/troubleshooting docs. See `muzmesh/PHASE15-RELEASE.md`.
- Finished the phase: request ids and JSON access logs, self-hosted error reports (server and browser), daily activity metrics and admin-set message retention, in Settings > Operations (migration 118).
- UI unification pass: one file name across chat, artifact strip, panel and Files; Manage Agents title bar; phone layout checked on iPhone and Android profiles.
- Next: Phase 16 (desktop app), after owner approval.

## 2026-12-18: Phase 14 built

- Done: agent duties (responsibilities, daily run limit, quiet hours, escalation, pause), workspace stop switch, visible skipped runs, cancel, run_key on fires, duty and approval rules sent to agents. See `muzmesh/PHASE14-AI-EMPLOYEES.md`.
- Evidence: `tests/test_muzmesh_employees.py` (16), `muzmesh/employees/employees.test.ts` (4), existing routine tests unchanged, local browser run.
- Remaining: webhook triggers, server-side approval interception, token budgets.
- Next: Phase 15, after owner approval.

## 2026-12-18: Phase 13 built

- Done: merge or refuse stale saves, agent proposals with accept/reject, comments with quotes. See `muzmesh/PHASE13-COLLABORATIVE-ARTIFACTS.md`.
- Evidence: `tests/test_muzmesh_artifact_collab.py` (9), `muzmesh/artifacts/history.test.ts` (5), local browser run: two editors merged, proposal shown with System note, comment added.
- Remaining: no live co-editing (Yjs) or reviewer assignment.
- Next: Phase 14, after owner approval.

## 2026-12-18: Phase 12 built

- Done: file revisions, revise-in-place for agents, history and restore in the artifact panel. See `muzmesh/PHASE12-ARTIFACTS.md`.
- Evidence: `tests/test_muzmesh_artifacts.py` (8), `muzmesh/artifacts/history.test.ts` (3), local browser run: two agents, one file, restore, isolation probe blocked.
- Remaining: Sandpack/editors not adopted; purged files leave revision bytes.
- Next: Phase 13, after owner approval.

## 2026-12-18: Phase 11 built

- Done: `openagents-ui` version 1 (13 block types), validator, renderers, format hint to agents. See `muzmesh/PHASE11-RICH-RESPONSES.md`.
- Evidence: `muzmesh/rich/rich.test.ts`, `tests/test_muzmesh_rich.py`, local screenshots, one real reply each from Claude and Codex.
- Remaining: no local model tested; calculators (P2) not built.
- Next: Phase 12, after owner approval.

## 2026-12-18: Phase 10 built

- Done: owner approved M1 to M3. Dispatch limits, delegation status and task tree, `@agents`, presence. See `muzmesh/PHASE10-COLLABORATION.md`.
- Evidence: `tests/test_muzmesh_collab.py` (12), `muzmesh/collab/widgets.test.ts` (3), connector and handoff tests.
- Remaining: acceptance run with three real people; connector update on each computer for the two new handoff fields.
- Next: Phase 11 (rich responses), after owner approval.

## 2026-12-18: Phase 10 audit

- Done: roadmap added, baseline tests recorded, repository and OpenBot audited, Phase 10 plan written.
- Changed: `docs/v2/*`, one pointer in `muzmesh/ROADMAP.md`. No application code.
- Found: agent-to-agent mentions in threads are unbounded (audit 3.1).
- Blockers: none for M1 and M2. M3 needs teammates signed in.
- Next: owner approval of M1 and M2.
