# Decisions

Short records of architecture decisions: what was decided, why, and what would change it. Newest first. Status is one of: built, boundary (the seam exists, the system does not), rejected.

## D8. Workspace alignment: Work-first navigation and server-owned structure (2026-12-19) — in progress

**Decided** (the alignment brief's D1-D8, approved together; progress in `STUDIO-FLOOR-PLAN.md`):
navigation Option A "Work first" (Today, Chats, Work = Tasks/Projects/What we owe, Departments, Company, More; phone tabs Today/Chats/Work/Team);
departments stored on the server (built without a migration: the org record `muzmesh.org.updated` already holds names, order, members, manager and owner, now with a revision so a stale save gets 409);
a brief goes to the department thread with its manager bot by default, a private DM is the option (built: one thread per department, titled "<name> department");
one white primary per screen (the rail's "Brief the team");
house rules worded as advisory until enforcement exists (built);
machine and agent credentials may not write the chain of command (`PUT /v1/muzmesh/org` returns 403; built);
browser-only projects removed, guests are told to sign in (built; the Team board merged into Projects, project chat links on the server);
Business and Dev tools stay under More. The app is dark only.

**Why.** The audit found about 24 sidebar entries, decisions spread over Inbox, What we owe and chats, a palette that did nothing in studio mode, and an org sync that could replace the server's chain of command with one browser's copy.

**What would change it.** Option B (department-first feeds) can become the content of the department pages later without undoing A.

## D7. Cloud production on Cloudflare Containers; the Mac stays for development (2026-12-17) — built, not yet live

**Decided.** Production moves off the Mac so the team has it 24/7. One Worker fronts two Containers (backend, frontend), with external managed Postgres, R2 for files and backups, Cloudflare Access for sign-in. Details, costs and acceptance tests: `CLOUD.md`. Local development is unchanged and the local stable environment plus its tunnel stay as the rollback until cutover.

**Why this shape.** The audit of the code found a stateful Python server (psycopg2 pool, asyncio background loops, long-lived SSE, 110 Alembic migrations on Postgres). Workers can't run it, D1 can't hold the schema, and Container disks are wiped on restart, so Postgres can't live in one. Containers keep the upstream code unmodified, and R2 works through the existing S3 file store with only environment variables.

**What it costs to be wrong.** Containers are beta and the single-instance design restarts briefly on host moves. Streaming through a Container is untested for this app until the first real deployment. A managed Postgres is a separate vendor and bill.

**Would change it.** If streaming or restarts prove unreliable, run the same two images on a small VM (the pipeline's images and migration steps carry over unchanged). If upstream ships a Workers-compatible backend, move the backend. Nothing here needs rewriting for either.

## D4. Stable team environment: native launchd on this Mac, not Docker; token access for now (2026-12-17)

**Decided.** The team environment runs natively under `launchd` (Postgres 16, uvicorn, `next start`, Caddy) from immutable git-built releases, driven by `muzmesh/ops/muzmesh-ctl`. Docker isn't installed here and a VM adds memory and file-sync cost on a laptop. Upstream's Compose files are untouched and read the same environment variables, so a container host stays possible. One origin (Caddy) with the frontend built for `/wsapi` means the public URL can change (tunnel, later cloud) without a rebuild.

**Per-person identity (resolved 2026-12-17, see below).** The next paragraph describes the problem as first found.

**Problem as first found: per-person identity.** Sign-in and email invites are built on Firebase (`IDENTITY_MODE` standalone has no login). Malik and Muzamil can join with the workspace token and connect their own AI accounts, but they appear as "Guest" and the token grants workspace-level access. Trigger to fix it: the first time the token is shared beyond the two named people, or before the tunnel goes live. Options, in order of preference: a Cloudflare Access policy at the edge plus a small local identity extension that trusts its signed header; or a self-hosted OIDC provider. Decide this before enabling the tunnel.

**Also open.** Reboot before login doesn't start the services (LaunchAgents). Backups are on the same disk until copied elsewhere. The swap interrupts for about 2.6s; two-slot blue/green would make it zero but isn't justified yet.

## D6. Cloudflare as supporting services only (2026-12-17)

**Decided.** The app (frontend, backend, Postgres) stays on this Mac. Cloudflare provides R2 (encrypted off-site backups), Tunnel and Access, nothing that runs our code. **Rules:** (1) backups are encrypted with `age` before upload, so R2 holds ciphertext and the private key lives off the bucket; (2) the R2 token is scoped to one bucket; (3) the tunnel cannot start unless Access sign-in is configured and the backend has it on, and it shuts itself down if an anonymous request can reach the app; (4) DNS changes and going live each need an explicit flag, and privileged boot configuration is generated for the owner to run, never run by us; (5) connectors authenticate with per-device credentials from pairing codes, and with an Access service token only when they cross the edge from another machine. **Found:** `muzmeshcreative.com` is on GoDaddy DNS, so the hostname needs a DNS decision before the tunnel can exist. **Portability:** all settings are environment variables and S3-compatible storage is supported, so a move to Cloudflare-hosted compute would not change the application.

## D5. Sign-in through Cloudflare Access, not Firebase (2026-12-17)

**Decided.** Cloudflare Access authenticates people at the edge; a small backend extension (`app/muzmesh/access`) verifies Access's signed token and issues a standard workspace session, the same session type the app already accepts (`firebase_auth.mint_workspace_session`). Nothing downstream changes: users, memberships, roles and email invites work as they do for any signed-in person. Off unless configured; `MUZMESH_ALLOWED_EMAILS` is a second lock. **Why not Firebase or our own login:** no Google dependency, no passwords to store, and Cloudflare already fronts the tunnel. **Rule:** the token is trusted only after signature, audience, issuer and expiry all check out; the origin listens on loopback only, so there is no path around Access except the workspace token used by machines. **Trigger to revisit:** a person who can't use any Access identity provider (email one-time PIN is the fallback), or a move off Cloudflare.

## D3. Long-term acceleration: boundaries now, systems when justified (2026-12-17)

**Goal.** Routine customizations should eventually need configuration or a natural-language request, not edits to the OpenAgents core. **Decision.** None of the advanced systems is built yet. For each one, the seam it needs already exists or is named below, together with the rule that keeps it open and the measured trigger that justifies building it. Build one only when its trigger fires, and record it here.

The extension model (ARCHITECTURE.md) is the foundation for all of them. Upstream files carry one-line hooks only. Features are declarative extension objects in `muzmesh/` folders, enabled from one list per layer.

| Capability | Status | Seam that exists today | Rule that keeps it open | Trigger to build it | First step when triggered |
|---|---|---|---|---|---|
| Configuration-driven UI and workflows | boundary | `MuzmeshExtension` objects are plain data plus component references, checked by `validateExtensions`. Enablement is one list per layer: `EXTENSIONS` in the frontend, `ROUTERS` in the backend. Workflows already exist upstream (`services/workflow.py`). | No side effects at import, and an extension never reads another extension's internals. Workflow features extend upstream workflows; no parallel engine. | Twice the team wants an extension switched on, off or configured per workspace without a release. | `muzmesh_extension_settings` table (workspace, extension id, enabled, JSON config). Admin-only endpoint with the check on the server. The registry filters by it. |
| Schema-driven settings and dashboards | boundary | `SettingsExtension` (member or admin access) and widget slots. `SlotProps` is the only contract a widget sees. | Settings values go through one API helper and are stored per extension. A slot widget gets everything from `SlotProps`. | A third settings page that is only form fields, or a dashboard is requested (Phase 8). | Accept `fields: FieldSchema[]` in place of `component`, rendered by one generic form built from `components/ui`. The backend validates with a pydantic model per extension. Add a `dashboard` slot. |
| Dynamic widget and extension loading | boundary | Backend routers load lazily from `"module:attr"` strings. Frontend views and slots render only through the registry. | Upstream code never imports an extension directly, only through `muzmesh` hooks. | Extension code measurably slows the first load, or a client-specific extension must ship separately. | Code-split with `React.lazy` / `next/dynamic` inside the registry. Code loaded at runtime from outside this repository is **rejected** (unreviewed code); separate packages would be built and signed from our repository. |
| Reusable feature generators | boundary | The recipe in DEVELOPMENT.md and three working examples: about, reasoning effort, usage. | Every extension keeps the same layout (`extension.ts`, `api.ts`, `router.py`, `models.py`, `tests/test_muzmesh_<id>*`), so it can be generated. | A third extension started by copying an existing one by hand. | `muzmesh/scripts/new-extension <id>` writes the skeleton from `about`, adds the registry lines and a test. |
| Semantic codebase indexing | boundary | CODEMAP.md, the hook table in CUSTOMIZATIONS.md, `Muzmesh` comment markers on every hook. | Every hook is marked and listed in the same commit. Docs change with the code. | CODEMAP or the hook list is found stale, or agents repeatedly spend many searches finding code that CODEMAP should point to. | Generate the hook table from the `Muzmesh` markers and fail the check when it differs from CUSTOMIZATIONS.md. Embeddings only if that still isn't enough. |
| Dependency-aware incremental builds | partly built | `tsc` incremental, Turbopack dev cache, `vitest related`, connector reverse-require selection (D2), backend name mapping. | Test and build selection lives in `workspace/scripts/test-affected.sh` and `muzmesh/scripts/`, never in upstream config. | Backend name mapping misses a regression that the full run then catches, or a step exceeds its target in BENCHMARKS.md. | Backend import-graph selection with Python `ast`, the same approach as D2. |
| Automated regression testing | built (local) | The baseline gate (D1). | Known failures are committed data (`muzmesh/test-baseline.json`), not memory. | A second regular contributor, or PRs into `muzmesh/workspace`. | GitHub Actions on the fork running `FULL=1 test-affected.sh` with the gate. Uses Actions minutes, so ask first. |
| AI-powered customization inside OpenAgents | boundary | Agents already run inside OpenAgents. The runtime command bridge exists on the connector. Extensions are small declarative diffs that an agent can write from DEVELOPMENT.md. The gate gives an automatic check. | Every customization goes through extension files plus registry lines, as a reviewable diff on a branch. Nothing edits a running deployment. | The generator and per-workspace configuration exist, and Phase 3 previews exist. | A workspace skill: request → generator → `test-affected.sh` → preview → PR. A person approves the merge and the deploy. |
| Isolated previews and admin-approved deployments | boundary | Dev runs on its own SQLite database. `/v1/muzmesh/about` reports the build and extensions. Production deploys need approval (ROADMAP non-negotiables). | Configuration comes from the environment. No preview shares a production database. | Phase 3 hosting decision. | A preview per branch with its own database and fictional fixtures. Production promotion behind an approval gate (GitHub environment protection) that only admins can approve. |

## D2. Connector tests follow the require graph (2026-12-17) — built

The connector suite always ran in full. `muzmesh/scripts/affected-node-tests.js` builds a reverse dependency graph from `require`/`import` across `src/`, `bin/` and `test/`, plus quoted file names, because some tests spawn `bin/agent-connector.js` or `path.join(..., 'src', 'x.js')`. It prints the test files that reach a changed file. It answers ALL when a change can't be traced: `package.json`, fixtures, `registry.json`, deleted files. Two mutation checks (`src/adapters/codex.js`, `src/installer.js`) found no failing test file outside the selection. Over-selecting is accepted and missing a test is not. If a miss is ever found, fix the graph, never the test.

## D1. A baseline gate instead of reading failure lists (2026-12-17) — built

Every suite has pre-existing upstream failures (15 frontend, 23 backend, 1 connector on this Mac). So every run "failed", and regressions had to be found by diffing lists by hand. `test-affected.sh` now writes JUnit XML from vitest, pytest and `node --test`. `muzmesh/scripts/regression.py` compares it with `muzmesh/test-baseline.json` and exits non-zero only for failures that are not known. It also lists tests that started passing. Order-dependent tests go in the baseline's `flaky` list by hand, and are ignored either way. Refresh with `UPDATE_BASELINE=1 FULL=1`, only from a run you have checked. `RAW=1` gives the old behaviour. The baseline is data about upstream; it is never a reason to skip a failure our code caused.
