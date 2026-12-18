# Admin guide

## Everyday
- Status: `muzmesh status` shows release, services, health, last backup and tunnel.
- Deploy: `muzmesh ship` from the worktree. It runs tests and the build, backs up and migrates when needed, restarts, and pushes `main`.
- Stop all background work: Routines page, "Stop all background work". Anyone can stop; only admins resume.
- Pause one agent: agent settings, AI employee, "Pause background work".

## Backups
- Automatic: daily, and before every deploy that changes the database. Copies are encrypted and sent off-site to R2.
- Retention: 14 daily, 8 weekly, 6 monthly, 5 pre-update (`ops/retention.py`).
- Check a backup restores: `muzmesh/ops/verify-restore.sh` (newest) or `muzmesh/ops/verify-restore.sh <dump> <revision>` to also test migration rollback. It uses a throwaway database and never touches production.

## Restoring production (needs owner approval)
1. `muzmesh status` and note the release.
2. Run `verify-restore.sh <dump>` first to confirm the dump is good.
3. Stop the backend, `pg_restore --clean` the chosen dump into `muzmesh_stable`, start the backend, then check `muzmesh status` and the app.
4. If the restored database is at an older revision than the code, deploy the matching release or run `alembic upgrade head`.

## Rolling back a release
- Code: deploy the previous commit with `muzmesh ship` from a worktree checked out at it.
- Database: migrations are additive and have downgrades. Test the downgrade on a restored copy with `verify-restore.sh "" <revision>` before running it for real.

## Feature switches (set in `~/MuzMesh/stable/env`, then restart)
| Switch | Turns off |
|---|---|
| `MUZMESH_RICH_UI=0` | rich reply blocks hint to agents |
| `MUZMESH_ARTIFACT_REVISE=0` | agents updating files in place |
| `MUZMESH_EMPLOYEES=0` | AI-employee policy and hint |
| `MUZMESH_AGENT_CHAIN_LIMIT=0` | the agent-to-agent chain limit |

## Load test (throwaway backend only)
See `PHASE15-RELEASE.md` for the setup and the last results. The script refuses production URLs.
