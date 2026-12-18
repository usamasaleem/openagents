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

## Not done in this phase

- UI unification (separate track, see above).
- Central error reporting service (none free and self-hosted that's worth the setup yet; backend logs stay in `~/MuzMesh/stable/logs`).
- Event retention limits. Backups have a retention policy (`ops/retention.py`); workspace messages are kept indefinitely.
- Load test with real agent CLIs. The test posts as agents through the API; model latency isn't included.
