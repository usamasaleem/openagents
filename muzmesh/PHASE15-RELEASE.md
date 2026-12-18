# Phase 15: Reliability and release

The workspace UI redesign is not part of this phase. Another work track is doing it (Studio Floor rail, departments as bot teams). Everything else in the Phase 15 gates is below, with evidence.

## Release gates (2026-12-18)

| Gate | Result | Evidence |
|---|---|---|
| Phases 1–9 regression suite | Pass: 0 new failures. Frontend 1,408 ran (11 old failures now pass), backend 2,843 ran (failures all in the baseline), connector 3,854 ran (1 local-only packaging check, `ws` missing from this Mac's `node_modules`) | `FULL=1 workspace/scripts/test-affected.sh` |
| End to end: shared thread, delegation, artifact create/revise, proposal accept, approval boundary, background run, stop switch, isolation | Pass | `tests/test_muzmesh_release_e2e.py` |
| Security review | Done, no blocking findings | `SECURITY-REVIEW.md` |
| Load: 3 people + 6 agents, 60 s, production settings (1 worker, pool 10) on Postgres 16 | 0 errors. Post message p50 21 ms / p95 81 ms. History p50 8 ms / p95 24 ms. Upload p50 15 ms / p95 26 ms. Backend 142→147 MB, CPU avg 14% | `ops/load-test.py` against a throwaway backend |
| Backup restore | Newest production backup restored into a throwaway Postgres in under 1 s, no errors, row counts match | `ops/verify-restore.sh` |
| Migration rollback | On the restored copy: 116→117, back to 115, up to 117 again, data intact (2,984 events) | `ops/verify-restore.sh "" 115` |
| Feature switches turn features off | Tested: `MUZMESH_RICH_UI`, `MUZMESH_ARTIFACT_REVISE`, `MUZMESH_AGENT_CHAIN_LIMIT`, `MUZMESH_EMPLOYEES` | `tests/test_muzmesh_{rich,artifacts,collab,employees}.py` |
| No paid dependency | No dependency added since Phase 10. Hosting is this Mac, Cloudflare Tunnel/Access free tier, R2 free tier for encrypted off-site backups | `git diff` of package files |
| Docs | Admin, user, troubleshooting, security review added. Setup is already in `DEPLOYMENT.md` and `CONNECT-QUICKSTART.md` | this folder |

There is no separate staging server. The restore and rollback checks ran on a copy of production data in a throwaway database. That copy is the staging step.

## Performance items already in place

- Long conversations are virtualized (`components/chat/chat-messages.tsx`).
- Image and browser previews load lazily, and inline HTML loads only when its message renders.
- Request logs include method, path, client and status (`app/main.py`). Routine skips and gate failures are logged with the routine id.

## Operations (added to finish the phase)

Extension `ops` (`backend/app/muzmesh/ops/*`, migration `118_muzmesh_ops`, `frontend/muzmesh/ops/*`). Switch: `MUZMESH_OPS=off`.

- **Structured logs and run correlation.** Every request gets an `X-Request-ID` (a valid incoming one is kept, so a client or Cloudflare can pass its own) that is returned in the response and written on one JSON access line per request (`muzmesh.access`: rid, method, path, status, ms). Query strings are never logged. Log records carry `request_id` for any handler format. Background runs already carry `run_key` (Phase 14).
- **Error reporting, self-hosted.** Unhandled server exceptions and uncaught browser errors go to `muzmesh_error_reports`, grouped by fingerprint (numbers and ids stripped), with count, first/last seen, the last request id and the stack. Browsers send at most 10 distinct errors per page load. Admins read their workspace's errors in Settings > Operations; server errors (not tied to a workspace) are shown to owners only.
- **Usage metrics.** Settings > Operations shows messages by people and agents, background runs, skipped runs and errors per day for 14 days, counted from the database.
- **Retention controls.** Off by default (messages kept forever). A signed-in admin can choose 30, 90, 180 or 365 days; the page shows how many messages that would delete and asks to confirm. A sweep every 6 hours deletes only chat messages (`workspace.message.posted` and `.recalled`) older than that; files, artifacts, threads and routine history stay. Minimum 30 days, enforced by the server.
- **Clients.** Checked in a desktop browser and a phone-sized browser (see below). The installed desktop app is Phase 16.

## UI unification

Audited the sidebar, agent pages, Manage Agents, shared chat, the artifact panel and the activity tabs side by side, then fixed what didn't match. Shortcuts and workflows are unchanged.
- One file name everywhere: the stored `YYYYMMDD_HHMMSS_` prefix no longer shows in the artifact strip, artifact panel header, Files or share dialogs (it already didn't in chat cards).
- Manage Agents now has the same title bar as every other view, titled like its button.
- Phones: real iPhone and Android profiles get the single-pane phone layout with no sideways scroll; background extension work (error reporter, presence) now runs there too through the new `app-background` slot.
The Studio Floor rail is an experiment and stays out of main.

## Not done in this phase

- Load test with real agent CLIs. The test posts as agents through the API; model latency isn't included.
