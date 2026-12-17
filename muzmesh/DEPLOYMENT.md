# Deployment: the stable team environment on this Mac

Built 2026-12-17 (Phase 3, local). Nothing here is on the internet. Everything listens on `127.0.0.1`. One script runs it all: `muzmesh/ops/muzmesh-ctl`, installed as `muzmesh`.

## Two environments

| | Dev | Stable (team) |
|---|---|---|
| Purpose | Change code, see it instantly | The workspace the team uses |
| Start | `workspace/scripts/dev.sh` | `muzmesh start` (also starts by itself at login) |
| URL | http://127.0.0.1:3001 (API :8000) | **http://127.0.0.1:8480** |
| Database | SQLite `workspace/backend/.dev.db` | Postgres 16, `muzmesh_stable`, port 5433 |
| Code | your working tree, hot reload | an immutable release built from a git commit |
| Data | throwaway | `~/MuzMesh` (never in git) |

The official OpenAgents app (`/Applications/OpenAgents.app`) and its data are not touched. Stable uses its own database, ports and `launchd` labels (`com.muzmesh.stable.*`).

## Commands

```sh
muzmesh status            # services, release, health, database size, last backup, tunnel state
muzmesh start | stop | restart [service]   # services: postgres backend frontend proxy
muzmesh update [ref]      # build + migrate + swap; default ref fork/muzmesh/workspace
muzmesh rollback          # back to the previous release
muzmesh backup            # pg_dump + uploaded files, now
muzmesh restore FILE      # into a NEW database, never over the live one
muzmesh logs [service]
muzmesh tunnel-config     # prints the Cloudflare steps (enables nothing)
```

Re-run `muzmesh/ops/muzmesh-ctl install` after editing the script. It is idempotent and keeps the database, env file and secrets.

## How it is put together

```
browser / agn connector
        |
   Caddy  127.0.0.1:8480  (one origin)
     |  /wsapi/*  and  /v1/*  ->  backend  127.0.0.1:8482  (uvicorn, 2 workers)
     |  everything else       ->  frontend 127.0.0.1:8481  (next start)
                                     |
                             Postgres 127.0.0.1:5433   ~/MuzMesh/postgres
```

- The frontend is built with `NEXT_PUBLIC_API_URL=/wsapi`, so the browser always calls its own origin. The same build works at `http://127.0.0.1:8480` and behind a tunnel hostname. **No rebuild is needed when the public URL changes.**
- `~/MuzMesh/stable/env` (mode 600) holds the database URL and the generated session secret. `MUZMESH_PUBLIC_URL`, `CORS_ORIGINS`, `FRONTEND_BASE_URL` and `PUBLIC_API_BASE` are the only values that change for a tunnel.
- Releases live in `~/MuzMesh/stable/releases/<sha>` (backend venv, frontend build). `current` is a symlink. The last three are kept.
- Docker is not used, because Docker isn't installed here and a VM adds load for no gain on one Mac. The upstream `docker-compose.prod.yml` is untouched, and the backend and frontend read the same environment variables there, so moving to a container host later needs no code change.

## Keeping it running

- `launchd` agents with `KeepAlive`: a crashed service restarts in about a second. Tested by killing each service with `kill -9`, including Postgres (it recovered and the workspace was intact).
- `com.muzmesh.stable.awake` runs `caffeinate -i -m`, so the Mac doesn't idle-sleep. A **locked screen is fine**. Closing the lid, or a reboot before login, stops it. On a reboot the services start when you log in. Starting before login needs auto-login or a system-level LaunchDaemon (needs sudo; not done).
- Backups: `muzmesh backup` runs at 03:15 and 13:15, and before every update. Dumps (and a tarball of uploaded files) go to `~/MuzMesh/backups`: 14 days of scheduled ones, the 10 newest pre-update ones. The restore path was tested into a scratch database.
- Backups sit on the same disk. Copy `~/MuzMesh/backups` somewhere else (external drive, iCloud Drive, restic) before relying on them.

## Updating without interrupting the team

`muzmesh update` builds the new release **next to** the running one (about 50s), backs up, runs `alembic upgrade head`, flips `current`, restarts backend and frontend, and waits for health. If the new release isn't healthy it switches back by itself. Measured interruption during the swap: **about 2.6s** (a request in that window fails and the page recovers on reload). Migrations are additive, so rolling back the code needs no schema rollback.

Normal flow: work and test in dev → commit and push to `fork/muzmesh/workspace` → `muzmesh update` → check `muzmesh status` and the About page.

## Members

The workspace "Muzmesh Creative" is in the stable database. Its token is in `~/MuzMesh/stable/workspace-token.txt` (mode 600; shown nowhere else). Malik and Muzamil can open the workspace by pasting that token, and each connects their own AI accounts with `agn` on their own machine (credentials stay on their machine; the backend never receives them).

**Limit:** invites by email and per-person sign-in need a hosted identity provider (Firebase), which this standalone setup does not have. Until a local identity layer exists, everyone who uses the token appears as the same "Guest" and holds the token's access. Treat the token like a password and share it only with the two people you trust. See DECISIONS.md D4.

## Sign-in and the tunnel (Cloudflare, no Firebase)

How it works: Cloudflare Access sits in front of the public hostname and only lets the named emails through. Behind it, the page asks the backend (`POST /v1/muzmesh/auth/cloudflare`) to trade the Access login for a normal workspace session. The backend verifies Cloudflare's RS256 signature, the application's AUD tag, the issuer and expiry, and optionally checks `MUZMESH_ALLOWED_EMAILS` as a second lock. From then on each person is a real signed-in user: their own identity, roles, and email invites. Loopback (`http://127.0.0.1:8480`) keeps the workspace-token form for you as admin and for agent connectors, which authenticate with `X-Workspace-Token` on `/v1`.

Set up (after `cloudflared tunnel login` in a browser):

```sh
muzmesh tunnel-setup workspace.<your-domain>     # tunnel + DNS for that one hostname, starts it
muzmesh access <team>.cloudflareaccess.com <AUD-tag> email1,email2,email3
muzmesh update                                   # rebuild is only needed once, for the Access-aware frontend
```

Create the Access application in Cloudflare Zero Trust (Access → Applications → Self-hosted, hostname above, one Allow policy for the same emails). Its page shows the AUD tag, and the team domain is under Settings.

## Cloudflare Tunnel (reference)

`muzmesh tunnel-config` prints the exact steps. It needs your approval because it logs in to your Cloudflare account, creates a tunnel and changes DNS. Put a Cloudflare Access policy (team emails only) in front before sharing the URL, because the token is the only other lock.

## Dev loop and tests

Unchanged: `workspace/scripts/dev.sh`, `workspace/scripts/test-affected.sh` (DEVELOPMENT.md). Stable is for using the app, not editing it.
