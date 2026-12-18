# Muzmesh AI Workspace: roadmap

The persistent plan for turning this OpenAgents fork into Muzmesh Creative's unified AI workspace. Update the status table at the end of every phase or milestone. Detail lives in the other files in `muzmesh/`. Do not copy it here.

## Status

Phases 10 to 15 (OpenAgents 2.0) are planned in `docs/v2/ROADMAP.md`; progress is in `docs/v2/progress.md`.

Phase 10 (collaborative workspace): built 2026-12-18; see `muzmesh/PHASE10-COLLABORATION.md`.

Phase 11 (rich responses): built 2026-12-18; see `muzmesh/PHASE11-RICH-RESPONSES.md`.

Phase 12 (artifacts with history): built 2026-12-18; see `muzmesh/PHASE12-ARTIFACTS.md`.

Phase 13 (collaborative artifacts): built 2026-12-18; see `muzmesh/PHASE13-COLLABORATIVE-ARTIFACTS.md`.

| Phase | Mode | Status | Notes |
|---|---|---|---|
| 0. Preserve existing work | STANDARD | Done 2026-12-17 | `checkpoint/2026-12-17/*` branches; see CUSTOMIZATIONS.md |
| 1. Development acceleration | STANDARD | Done 2026-12-17 | `workspace/scripts/dev.sh`, `test-affected.sh`; see BENCHMARKS.md |
| 2. Modular customization architecture | DEEP | Done 2026-12-17 | Registries + hooks (ARCHITECTURE.md), reasoning effort, usage and command bridge as extensions, upstream trial merge passed |
| 3. Centralized team deployment (revised) | DEEP | Live from this Mac behind Cloudflare Access since 2026-12-17; cloud failover built and tested, waiting on two outside answers | Live: `ai.muzmeshcreative.com`, three sign-ins gated by Access, daily backups with encrypted off-site copies in R2 (restore tested), uptime monitor, GitHub repo `Muzmesh-Creative/muzmesh-workspace` with CI and upstream-sync workflows. Failover: Cloudflare Worker + Containers needs the Workers Paid plan (fee waiver requested from Cloudflare, draft in `cloud/STARTUP-SUPPORT-REQUEST.md`); free fallback is the tested VM bundle in `cloud/vm/` (Oracle Always Free). Open: Cloudflare's reply or the VM, the real signed-in load test, a real remote-connector test. Not available: branch protection on a private repo (needs a paid GitHub plan), start-at-boot (FileVault) |
| 4. AI control centre | DEEP | Implemented, pending real-device validation | Reasoning effort, usage monitoring and the connector command bridge are in; slash commands are built (backend: permissions, catalog gate, destructive confirm, audit; composer `/` menu with confirm and result feedback), implemented and deployed 2026-12-17 (slash commands, personal-computer execution status, isolation tests); **pending real-device validation** on Malik's and Muzamil's computers (CONNECT-QUICKSTART.md), then accounts |
| 5. Team collaboration | DEEP | Live 2026-12-18, single-user smoke verified | fefb26cf9 deployed. Multi-user production validation pending. See PHASE5-COLLABORATION.md |
| 6. Development workspace | STANDARD | Live 2026-12-18. Verified signed-in report retrieval on this Mac. External release actions simulated only. | See PHASE6-DEVELOPMENT.md |
| 7. Business operations | STANDARD | Live 2026-12-18, signed-in check pending | Business extension on team projects: sales, design and marketing pipelines with owner approval past review, agent drafting in private threads (drafts only, nothing sent), management report. c9c3f4de6 deployed with migration 113. See PHASE7-BUSINESS.md |
| 8. Product experience | STANDARD | Live 2026-12-18, signed-in check pending | Home dashboard you can customize (work, agents and models, limits, computer, activity), palette actions (new thread, Home, theme), Muzmesh views loaded on first open (smaller first load). 36eb9457f deployed, no database change. See PHASE8-EXPERIENCE.md |
| 9. Official update management | STANDARD | Live 2026-12-18 | Compatibility report (`scripts/upstream-report.py`: in-memory trial merge, hook files, migration clashes, heads, dependencies), daily sync opens an integration branch and PR or issue with the report, CI regression gate now really runs (it never installed dependencies before), cloud deploy gated off, runbook with approval and rollback in UPSTREAM.md. First real update (7 upstream develop commits) went through the flow and is deployed (d531eb18c, CI green) |
| Long-term acceleration (cross-cutting) | STANDARD | Boundaries set 2026-12-17 | DECISIONS.md D1-D3: regression gate and connector test selection built; seven capabilities have a seam and a trigger and are not built |

## Role and objective

Lead architect, full-stack, AI infrastructure and DevOps owner. Build one application where the whole company manages AI agents, subscriptions, models, development projects, design, sales, marketing and shared workflows, while keeping the benefits of official OpenAgents updates.

Optimize for fast changes, low repeated token use, low maintenance, modular extension, central feature delivery, secure multi-user work, native runtime integration and reliable upstream compatibility.

## Method

- Goal, plan, execute, validate. One phase at a time, in small milestones that can each be tested on their own.
- Task modes: **QUICK** (small UI change, isolated fix), **STANDARD** (feature, integration), **DEEP** (architecture, security, auth, permissions, major migration).
- Parallel work only for independent tasks, each in its own Git worktree.
- No full-repository audits for routine changes. Read `muzmesh/CODEMAP.md` (when present) and these docs first.

## Phase 2 milestones

1. Code map and architecture (QUICK). Done 2026-12-17.
2. Registries and one-line hooks for nav, views, settings and backend routes (DEEP). Done 2026-12-17. Composer, agent cards and connector commands are deferred to M3/M4, where their first real users are.
3. Move reasoning effort onto the hooks as the proof. Done 2026-12-17: new `modelFields` slot; upstream frontend footprint for the feature went from about 145 lines in 7 files to about 19 in 4.
4. Rebuild usage monitoring and the command bridge from checkpoints as the first extensions. Usage done 2026-12-17 (adds widget slots, i18n merge, `extensionRequest`, view navigator, model registration; tables renamed `muzmesh_usage_*`, migration renumbered 110). Command bridge connector side done 2026-12-17; the server endpoint and composer UI that send `command.run` are a new DEEP milestone (who may run commands on whose agent).
5. Validate: affected tests plus a trial merge of the latest upstream `develop`. Done 2026-12-17: `develop` had not moved, so the trial used `openagents-release` (406 commits, 339 files ahead): 2 one-line conflicts, both on Muzmesh hook lines; one alembic head; no new test failures (see UPSTREAM.md).
6. (Phase 4 start) Runtime commands from the composer: `POST` endpoint that emits `workspace.agent.control {action: 'command.run'}` after a backend permission check, plus a `/` command menu in the composer slot. DEEP.

## Phases

### 0. Preserve existing work
Inspect Git state. Keep all committed and uncommitted work, especially reasoning effort. Make a safe branch and a recoverable checkpoint. Identify the upstream repository and version.

### 1. Development acceleration
Benchmark exploration, installs, frontend, backend and connector builds, tests, preview and deploy. Fix the three biggest bottlenecks (HMR, persistent services, incremental compilation, caches, parallel and affected-only builds and tests, auto reload, Docker layers, single-command startup). Record before and after numbers.

### 2. Modular customization architecture
Small extension points for dashboard widgets, navigation, settings panels, model providers, account management, runtime commands, usage monitoring, workflows, events, themes and UI components. Reuse OpenAgents interfaces. No heavy plugin framework. Keep upstream edits small and traceable.

### 3. Centralized team deployment
Hosted edition (for example `ai.muzmeshcreative.com`) with dev, staging and production; automated builds and checks; incremental deploys; persistent database; HTTPS and secure auth; team access; backups, versioning and rollback; local connector compatibility; macOS, Windows and browser clients. Check migration and compatibility first. Never delete or migrate workspace data without approval. Provide an update path for local connectors.

### 4. AI control centre
- Accounts: several subscription accounts, separate auth profiles, secure credential storage, naming, per-agent choice, health status, per-user isolation.
- Models and reasoning: exact active model, switching, native reasoning effort, provider capabilities, per-conversation and per-agent settings, quick controls in the composer, keep history where the runtime allows.
- Usage: provider-reported session and weekly allowance, reset times, tokens, context use, API cost and balance where available, per-account and per-agent breakdown. Never fabricate usage. Label provider-reported versus locally recorded numbers.
- Native commands for Claude Code, Codex and OpenCode (model, effort, compaction, status, skills, sessions) where the runtime supports them. Never simulate them with prompt text.

### 5. Team collaboration
Server-synced shared projects, shared-by-default new threads, optional private threads, project permissions, shared agents, roles, project knowledge, task assignment, activity, collaborative workflows, explicit bulk sharing of old threads. Keep existing conversations private. Enforce permissions on the backend. Respect provider auth and subscription terms.

### 6. Development workspace
GitHub repos, local and remote, branches, worktrees, parallel agents, changed files, diffs, terminal, live preview, PRs, AI review, tests and deploys. Prevent overlapping destructive changes. Require approval to merge or deploy production.

### 7. Business operations (modular extensions, not core)
Sales (leads, research, outreach drafts, follow-ups, proposals, pipeline), design (briefs, exploration, design systems, direction, assets, client feedback), marketing (content plans, social, campaigns, brand knowledge), management (progress, allocation, activity, approvals, reports).

### 8. Product experience
Consistent design system, clear hierarchy, fast navigation, command palette, custom dashboards, responsive, accessible, light and dark, clear agent, account and model status, fast rendering. Reliability before decoration.

### 9. Official update management
Upstream remote, independent custom versions, release detection, compatibility reports, integration branches, regression tests, careful conflict resolution, custom features and migrations preserved, approval before production, rollback. Never assume an upstream update merges cleanly.

## Knowledge files (in `muzmesh/`)

AGENTS.md, ROADMAP.md, CODEMAP.md, ARCHITECTURE.md, CUSTOMIZATIONS.md, DEVELOPMENT.md, DEPLOYMENT.md, DECISIONS.md, UPSTREAM.md, BENCHMARKS.md. Each is created when its phase needs it. No duplication. Agents read these before exploring unrelated code.

## Performance targets (engineering targets, measured, not promised)

Frontend hot reload under 1s, local preview under 2s, backend reload under 5s, fast targeted tests, incremental builds, little repeated exploration, fast central deploys.

## Non-negotiables

No needless rewrite. Keep existing features and customizations. Stay upstream compatible where practical. Never expose credentials, bypass provider limits, fabricate usage, weaken security, expose private conversations, run destructive operations or deploy production without approval. Do not over-engineer.
