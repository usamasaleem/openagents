# Deployment: the stable team environment on this Mac

> **Revised Phase 3:** production is moving to Cloudflare so it runs with the Mac off. See `CLOUD.md` and D7. This document describes the local stable environment, which stays as development's team copy and the rollback.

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
muzmesh offsite-setup | offsite-test | offsite-list | offsite-verify | restore-offsite   # R2 backups (section 1)
muzmesh system-units      # start-at-boot units + the sudo commands for you to run (section 2)
muzmesh tunnel-setup | tunnel-start | tunnel-stop | tunnel-verify   # gated, section 3
muzmesh access TEAM AUD EMAILS | owner EMAIL   # Cloudflare Access sign-in (section 4)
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
- `com.muzmesh.stable.awake` runs `caffeinate -i -m`, so the Mac doesn't idle-sleep. A **locked screen is fine**. Closing the lid stops it. By default services start when you log in; to start at boot, see section 2 below.
- Backups: `muzmesh backup` runs at 03:15 and 13:15, and before every update, into `~/MuzMesh/backups` (14 days of scheduled ones, the 10 newest pre-update ones). Off-site encrypted copies: section 1 below. Until `muzmesh offsite-setup` is done, backups are on this disk only.

## Updating without interrupting the team

`muzmesh update` builds the new release **next to** the running one (about 50s), backs up, runs `alembic upgrade head`, flips `current`, restarts backend and frontend, and waits for health. If the new release isn't healthy it switches back by itself. Measured interruption during the swap: **about 2.6s** (a request in that window fails and the page recovers on reload). Migrations are additive, so rolling back the code needs no schema rollback.

Normal flow: work and test in dev → commit and push to `fork/muzmesh/workspace` → `muzmesh update` → check `muzmesh status` and the About page.

## Members

Today (before the tunnel and Access exist) the workspace "Muzmesh Creative" is opened on this Mac with the workspace token in `~/MuzMesh/stable/workspace-token.txt` (mode 600, shown nowhere else). Once Access sign-in is on, people use their own identity (below) and the token is for admin and break-glass only.

## Cloudflare services around a local app

The frontend, backend and Postgres run on this Mac only. Cloudflare supplies three supporting services: R2 (off-site backups), Tunnel (the way in) and Zero Trust Access (who may come in). Nothing here uses paid compute: no Workers, VMs or containers run in the cloud.

**Credits.** I cannot see your Cloudflare account, so I could not confirm the $10,000 Startup Program credit. To check: dashboard -> Billing (look for the credit balance and its expiry). From Cloudflare's published program pages: credits cover most paid products, R2 is covered up to a cap of $10,000, Zero Trust is included, and credits are valid up to one year. The tier amounts on Cloudflare's pages conflict, and acceptance is at their discretion, so treat the dashboard as the source of truth. Our use is tiny and mostly inside the free tiers (R2 10 GB free, Access free up to 50 users), so the credits are a safety margin, not something this design depends on.

### 1. Off-site backups in R2 (encrypted, private)

Every backup (twice a day, and before every update) is encrypted on this Mac with `age` before it leaves. R2 only ever holds ciphertext, so a leaked bucket or token reveals nothing. Uploads use `rclone`. The token should be limited to one bucket.

You create the bucket and token (this is the one step I can't and shouldn't do):
1. Dashboard -> R2 -> Create bucket (e.g. `muzmesh-backups`). Leave **public access off** and do not enable the r2.dev URL.
2. R2 -> Manage API tokens -> Create API token -> permission **Object Read & Write** -> **Specify bucket**: that bucket only. Copy the Access Key ID and Secret.
3. In a terminal: `muzmesh offsite-setup`. It asks for the account ID, bucket and the two keys (the secret is hidden), creates the encryption key, stores everything in `~/MuzMesh/offsite.env` (mode 600), then tests upload, download, decrypt, delete, and that anonymous reads are refused.
4. **Copy `~/MuzMesh/keys/offsite-private.key` into a password manager now.** It is the only way to open the backups. If it exists only on this Mac, losing the Mac loses the off-site backups too.

| | |
|---|---|
| Schedule | 03:15 and 13:15, plus before every `muzmesh update` |
| Retention | newest of each of the last 14 days, 8 weeks, 6 months; 5 newest pre-update backups. Unrecognised files in the bucket are never deleted, and the job refuses to delete everything |
| Contents | Postgres dump and uploaded files, each `.age`-encrypted |
| Weekly check | on Sundays it downloads the newest dump, decrypts it and lists its tables (`offsite-verify`); the result shows in `muzmesh status` |
| Restore | `muzmesh restore-offsite [NAME] KEYFILE` downloads, decrypts and restores into a **new** database, and extracts files to a new folder. The live data is never overwritten |
| Tested | the whole path (encrypt, upload, prune, list, verify, restore) was run against a local folder standing in for R2. The R2 leg itself is untested until your credentials exist |

R2 and the S3-compatible `FILE_STORAGE_BACKEND=s3` setting also mean uploaded files could move to R2 later without code changes. That is a future option, not done.

### 2. Starting without a login (privileged commands are yours to run)

Automatic login stays off. Run `muzmesh system-units`: it generates start-at-boot units in `~/MuzMesh/system/` (validated with `plutil`, installed nowhere) and prints the exact `sudo` commands, the keep-awake settings, and how to undo it. The services run as your user, not root. Limits:
- **FileVault is on**: after any restart nothing runs until the disk is unlocked at the startup screen with your password. Power cuts and macOS updates cause restarts.
- A **locked screen is fine**; idle sleep is what stops the app, so set `sudo pmset -c sleep 0` (printed with the commands). A closed lid sleeps the Mac unless it is on power with an external display, or `pmset disablesleep 1`.
- **Docker** isn't used. Docker Desktop would start only at login; Colima or OrbStack can be started by a LaunchDaemon.
- In system mode `muzmesh update` and `restart` still work without sudo (they signal the process and launchd restarts it). `muzmesh start`/`stop` need `sudo launchctl`.
- Off-site credentials sit in a mode-600 file, because a boot-time service cannot read your login Keychain.

### 3. Tunnel: ai.muzmeshcreative.com

**Blocker to decide first.** Public DNS shows `muzmeshcreative.com` on GoDaddy nameservers (`ns19/ns20.domaincontrol.com`). A tunnel hostname must be in a Cloudflare zone. Options: (a) add `muzmeshcreative.com` to Cloudflare and switch its nameservers at GoDaddy. This moves the whole domain's DNS, including the website and any email, and must recreate every record first; or (b) use a separate domain that is already on Cloudflare; or (c) a Cloudflare partial (CNAME) setup, which needs a paid plan. Nothing has been changed.

Once a zone exists, the order is fixed so nothing is ever exposed unprotected:
1. `cloudflared tunnel login` (browser: sign in to Cloudflare, choose the zone). Writes `~/.cloudflared/cert.pem`.
2. `muzmesh tunnel-setup ai.muzmeshcreative.com --approve-dns`: creates the tunnel and the DNS record. **Starts nothing.** Without the flag it only prints what it would do.
3. Create the Access application (section 4) and run `muzmesh access ...`.
4. `muzmesh tunnel-start --approve-external-access`: refuses unless Access is configured and switched on in the backend. After starting it fetches the site as an anonymous visitor and requires every path to redirect to the Cloudflare login; if any path serves the app, it shuts the tunnel down again by itself. `muzmesh tunnel-stop` / `tunnel-verify` are always available.

### 4. Individual sign-in: Usama, Malik, Muzamil

Cloudflare Access is the front door; the app then makes each person a real signed-in user. In Zero Trust -> Access -> Applications -> Self-hosted: hostname `ai.muzmeshcreative.com`, an **Allow** policy listing the three emails only (login method: one-time PIN to the email, or Google). Then:

```sh
muzmesh access <team>.cloudflareaccess.com <AUD-tag> usama@...,malik@...,muzamil@...
muzmesh owner <the owner's email>        # becomes workspace owner at first sign-in
```

The backend does not trust the browser: `POST /v1/muzmesh/auth/cloudflare` checks Cloudflare's RS256 signature against the team's published keys, the application's AUD tag, the issuer and the expiry, then (a second lock) that the email is on `MUZMESH_ALLOWED_EMAILS`. It issues the app's ordinary session, so roles, grants, private threads and email invites apply per person. Add the other two from Settings -> Members by email.

**Agent connectors have their own credential, separate from people.** A signed-in member generates a single-use pairing code; the connector redeems it and receives a private per-device token tied to that member. The shared workspace token is no longer needed for new devices (existing behaviour of the app's permission model; see `workspace/docs/permission-model-v1.md`). Use `agn` with a pairing code, not the shared token.
- Connectors on this Mac talk to `http://127.0.0.1:8480` directly and never pass through Cloudflare.
- A connector on another machine must also pass the Access edge. Create an Access **service token** for it (Service Auth policy on the same application) and start it with `NODE_OPTIONS="--require <repo>/packages/agent-connector/src/muzmesh/access/cf-headers-preload.js"` plus `MUZMESH_CF_ACCESS_HOST`, `MUZMESH_CF_ACCESS_CLIENT_ID`, `MUZMESH_CF_ACCESS_CLIENT_SECRET`. It adds the two Cloudflare headers for that host only. Tested with a local server, not against real Cloudflare.
- Treat the old shared token (`~/MuzMesh/stable/workspace-token.txt`) as an admin and break-glass credential on loopback. Consider rotating it once everyone has signed in.

### 5. Staying portable to full Cloudflare hosting

Everything is environment-driven (same variables as upstream's Compose files), the frontend is built for a relative `/wsapi` so it works on any hostname, files can use S3-compatible storage (R2), and Postgres is a plain `DATABASE_URL`. Moving later means pointing `DATABASE_URL` at a hosted Postgres (reachable from Workers through Hyperdrive) and running the same backend and frontend in containers; the app code and the Access sign-in do not change.

## Dev loop and tests

Unchanged: `workspace/scripts/dev.sh`, `workspace/scripts/test-affected.sh` (DEVELOPMENT.md). Stable is for using the app, not editing it.
