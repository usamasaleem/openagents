# Cloud production (Phase 3, revised)

The team workspace runs on Cloudflare, 24/7, with the Mac switched off. The Mac stays the fast development machine. Decision record: D7 in `DECISIONS.md`. The local stable environment and its tunnel (`DEPLOYMENT.md`) stay as the rollback until cutover has been validated.

## What runs where

| Part | Where | Why |
|---|---|---|
| Browser entry, routing, health probe | One **Worker** (`cloud/src/index.ts`) | Same routing as the local Caddy: `/wsapi/*` (prefix stripped) and `/v1/*` to the backend, everything else to the frontend |
| Backend (FastAPI, psycopg2 pool, SSE, background loops, Alembic) | **Container**, `standard-2` (1 vCPU, 6 GiB) | A stateful long-running Python server. It cannot run in Workers (sync Postgres driver, threads, long-lived streams, 110 migrations) |
| Frontend (Next 16, standalone server) | **Container**, `basic` (1/4 vCPU, 1 GiB) | Upstream Next app untouched. Porting it to Workers would fork upstream for no gain |
| Database | **External managed Postgres** (provider chosen by the owner) | Containers have ephemeral disks, D1 is SQLite, and the schema and migrations are Postgres. Cloudflare has no first-party Postgres. Connect with `DATABASE_URL` |
| Uploaded files | **R2** (private bucket) through the app's own S3 file store | No code change: boto3 reads `AWS_ENDPOINT_URL_S3`. Tested in the production image |
| Backups | Encrypted `pg_dump` to a second private R2 bucket (`cloud/scripts/db-backup.sh`) | `age` encryption, restore tested into a scratch database |
| Sign-in | Cloudflare Access (unchanged) plus server-side token verification (unchanged) | Roles and individual identities are unchanged |

**Not moved, by nature:** the AI agents themselves. Claude Code and Codex run through each person's own subscription on that person's computer (the connector). The cloud hosts the workspace, conversations and files. If a teammate's computer is off, the workspace still works, but their agents are offline until it is on.

**Rejected:** Workers for the backend (incompatible), D1 (SQLite versus a Postgres schema), Durable Objects as the database (a rewrite), Postgres inside a Container (disk is wiped when the container sleeps or restarts).

## Environments

| | Local development | Cloud production |
|---|---|---|
| Run | `muzmesh` dev commands, hot reload, SQLite (unchanged) | Worker + Containers + external Postgres + R2 |
| Data | Its own SQLite file | Its own database. No dev code ever receives its credentials |
| Deploy | Not needed | GitHub Actions on merge to `main` (`.github/workflows/muzmesh-cloud.yml`) |
| Mac off | Nothing breaks | Production unaffected |

## Pipeline

Local development, then tests, then GitHub, then production.

1. **Pull request:** backend, frontend and connector tests through the regression gate (`FULL=1 test-affected.sh`), Alembic from scratch on real Postgres with a single-head check, Worker type check and routing tests, and both production images must build.
2. **Merge to `main`:** back up the database (encrypted, to R2), run `alembic upgrade head`, deploy Worker and Containers, then smoke test (anonymous requests blocked; a service token must reach `/ready`).
3. **Approval gate:** add required reviewers to the `production` GitHub environment to make step 2 wait for a person.
4. **Migration safety:** migrations must be expand-only (add, never drop or rename in the same release), so the previous release keeps working on the new schema. That makes code rollback safe. Destructive changes ship one release later.
5. **Rollback:** `npx wrangler rollback` returns the Worker and the Container image to the previous version in seconds. The database is restored from the pre-deploy backup only if a migration was destructive, which the rule above forbids.
6. **Speed:** `uv` and npm caches in Actions; Docker layers are cached per runner; the deploy job only runs for changes under `workspace/`, `muzmesh/` and the workflow.

## Secrets

Never in git. In GitHub (environment `production`) and Worker secrets: `DATABASE_URL`, `WORKSPACE_SESSION_SECRET`, `R2_FILES_ACCESS_KEY_ID/SECRET`, `R2_BACKUP_ACCESS_KEY_ID/SECRET`, `AGE_RECIPIENT` (public key), `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `CF_ACCESS_CLIENT_ID/SECRET` (a service token used only by the smoke test). The private `age` key lives only in the owner's password manager. Non-secret settings (team domain, AUD, allowed emails, bucket names) are in `cloud/wrangler.jsonc`.

The Worker rejects any request without the `Cf-Access-Jwt-Assertion` header that Access adds, and the backend still verifies that token's signature, audience, issuer and expiry and the email allowlist. A forged header gets through the Worker and is rejected by the backend with 401 (tested).

## Cost estimate (monthly, Cloudflare list prices checked 2026-12-17)

Containers bill memory and disk on the provisioned size for the time they run, and CPU only while busy. Both run 24/7.

| Item | Estimate |
|---|---|
| Workers Paid plan | $5 |
| Backend `standard-2`: memory 6 GiB, about $38.7; disk 12 GB, about $2.1; CPU at 10% busy, about $4.7 | about $46 |
| Frontend `basic`: memory 1 GiB, about $6.5; disk 4 GB, about $0.7; CPU, under $1 | about $8 |
| Durable Object duration for the two Container objects (always active) | about $8 (included allowance not counted; verify on the first invoice) |
| R2 storage and backups | under $1 for a few GB; no egress fees |
| **Cloudflare subtotal** | **about $65 to $70 a month** |
| Managed Postgres | from about $5 (single small node) to about $40 (a node with a replica). Chosen by the owner |

Roughly $70 to $110 a month in total, so the $10,000 credit covers Cloudflare's part for many years of this load. Cloudflare says credits apply to PlanetScale databases created through Cloudflare. That, and whether Containers are covered, must be confirmed in the dashboard's billing page. Anything on a third-party Postgres bill is not covered. The credit's eligibility could not be verified from here.

## Limits and risks (stated, not hidden)

- **Containers are in beta.** The docs say there is no fixed maximum runtime and that a host can still stop an instance, which then restarts on a fresh disk. The minute-by-minute probe restarts it after three failures. Expect a short interruption (seconds) on any host move or deploy.
- **Single backend instance.** Built-in autoscaling doesn't exist yet. One instance means one background scheduler, which the app needs, but also means a restart briefly drops open streams. Clients reconnect.
- **WebSockets and SSE through a Container are documented for the Containers library but not yet proven for this app.** The app streams with SSE only. This is the first thing to test on the real deployment (acceptance test below).
- **No Docker on the Mac before this work.** Image builds happen in GitHub Actions. Local testing now uses Colima (`brew install colima docker`).
- **The browser-automation feature (Playwright) is not included** in the cloud backend image's resource plan and will need more memory if the team turns it on.

## Acceptance tests for cutover

Run against the staging deployment first, then once more after DNS is switched:

1. Anonymous request to every path gets the Access login, never the app.
2. Each of the three people signs in individually; owner role present; an unlisted email blocked.
3. A message streams token by token to a second browser (SSE) and survives 10 minutes idle.
4. Upload a file, restart the backend container, download it (R2 persistence).
5. Kill the backend container: it recovers inside two minutes with no data loss.
6. Pair a connector from another computer with a pairing code and a service token; send a message to its agent.
7. Backup, then restore into a scratch database; row counts match.
8. `wrangler rollback`; the previous version serves.
9. Mac fully off: all of the above still pass.

## One-time setup (owner)

1. Cloudflare: Workers Paid plan; enable Containers; two private R2 buckets (`muzmesh-workspace-files`, `muzmesh-backups`) with separate bucket-scoped tokens; an API token for CI (Workers, Containers, R2 write on this account); an Access service token for the smoke test, allowed by a Service Auth rule on the application.
2. A managed Postgres, then its `DATABASE_URL` into the GitHub environment secret. Load the existing data with the restore command in `DEPLOYMENT.md` (`pg_restore`).
3. GitHub: a repository that holds the workspace source (see the open question in the roadmap), the `production` environment, the secrets above.

## Zero out-of-pocket rule and verified entitlements (2026-12-17)

Rule: monthly out-of-pocket infrastructure spend is $0. Nothing that bills outside the startup credits is activated without the owner's explicit approval.

Verified against the live account (read-only API calls):

| Item | Finding |
|---|---|
| Account type | `standard`; Enterprise applies per zone (quota 3 zones, 1 used: muzmeshcreative.com) |
| Workers Paid | **Not active.** `wrangler containers list` returns "Containers requires the Workers Paid plan" |
| R2 | Usable (bucket `launch-room-files` already exists); free tier is 10 GB-month, no egress fees |
| Credit balance and expiry | **Not readable** with the current token (billing scope missing); owner to confirm in the dashboard |

Consequences: the Container-based production in this document cannot be deployed until Workers Paid is enabled, which is a $5/month plan fee unless the credits cover it. This is held for approval. Until then production stays on the Mac behind the Access-protected tunnel, with the cloud stack fully built and tested up to the paid step.

Safeguards to configure once billing access exists: a billing notification at 50% and 90% of credit use, `max_instances` of 1 per container (already set), and no PlanetScale or other external subscription.

### Credit coverage, confirmed 2026-12-17 (owner's billing dashboard plus Cloudflare's startup program FAQ)

- Tier 3 credits: $10,000, active, 0% used. Programme start 2026-12-15, **expires 2027-12-15** (no extension on upgrade).
- Program caps: R2 $2,500, PlanetScale $2,500.
- Excluded: Registrar, AI Gateway, Workers AI. We do not use any of them.
- The program FAQ says credits cover "the vast majority of our compute, storage, and Developer Platform", that a paid plan may still show a payment prompt, and that eligible charges are covered while benefits are active. Workers and Containers are not on the exclusion list. The Workers Paid fee and Container usage are therefore expected to be covered. The first invoice must show them as credit-applied; verify it before relying on this.
- Buckets created (private, no public access): `muzmesh-workspace-files`, `muzmesh-backups`.

### Credit-expiry safeguard

All credits lapse on 2027-12-15. Before 2027-10-15, the owner decides whether to renew with Cloudflare or move production to a self-hosted target; the stack is container-based, so the move is a redeploy plus a database restore from the latest backup. Billing alerts at 50% and 90% of credits, plus a "usage over $X" alert, are set in Account settings, then Alerts.
