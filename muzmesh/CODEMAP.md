# Code map

Where things live, so agents can go straight to the right file. Paths are relative to the repo root. Sizes were measured on 2026-12-17. Keep this current when a phase adds or moves something.

## Top level

| Path | What |
|---|---|
| `workspace/frontend` | Next 16 web app (also bundled into the desktop launcher via Vite) |
| `workspace/backend` | FastAPI + SQLAlchemy + alembic backend (Postgres in prod, SQLite in dev and tests) |
| `packages/agent-connector` | Node CLI/daemon (`@openagents-org/agent-launcher`) that runs local coding agents and bridges them to a workspace |
| `packages/launcher` | Electron desktop app (macOS/Windows) |
| `muzmesh/` | Muzmesh docs (this folder) |
| `.github/workflows` | CI: `pytest.yml`, `agent-connector.yml`, deploy and release workflows (upstream's; we don't use their deploy targets) |

## Frontend (`workspace/frontend`)

| Concern | Where |
|---|---|
| Routes | `app/[workspaceId]/` (`page.tsx`, `threads`, `files`, `issues`, `knowledge`, `settings/<section>`), plus `app/login`, `auth`, `invite`, `share`, `oauth` |
| Desktop routes (must mirror web routes) | `desktop/router.tsx`, guarded by `desktop/routes-parity.test.ts`; launcher bridge in `desktop/host-api.ts` |
| Shell and layout | `components/layout/`: `wrapper.tsx` (desktop shell, picks view by mode), `mobile-shell.tsx`, `app-sidebar.tsx`, `app-header.tsx`, `layout-context.tsx` |
| Main navigation | `components/layout/nav-main.tsx` (sidebar `items`) and `nav-rail.tsx` (rail `items`); `ViewMode` union in `layout-context.tsx`; mobile in `mobile-header.tsx` |
| Settings | Sections list `SETTINGS_GROUPS` in `components/settings/settings-nav.tsx`; pages in `app/[workspaceId]/settings/<slug>/`; access gate `canAccessSettingsSection` |
| Chat and composer | `components/chat/` (`chat-input.tsx` is the composer, 303 lines) |
| Agents (profile, model, effort, usage) | `components/agents/` (`agent-profile-model-card.tsx`, `use-agent-model-options.ts`, `agent-usage-card.tsx`, `service-directory.tsx`) |
| Other feature areas | `components/{threads,files,knowledge,browser,issues,workflows,routines,inbox,skills,tasks,monitor,artifacts,sharing}` |
| Command palette | `cmdk` is already a dependency (`components/layout/search-menu.tsx`) |
| API client | `lib/api.ts` (3.1k lines, one class); base URL in `lib/api-base.ts` (`NEXT_PUBLIC_API_URL`) |
| Shared types | `lib/types.ts` (1.8k lines) |
| i18n | `lib/i18n/messages/{en-US,zh-CN}.ts`; every new string needs both |
| UI primitives | `components/ui/` (shadcn on `radix-ui`), Tailwind 4, `next-themes` |
| Tests | Vitest, colocated `*.test.ts(x)`; `vitest related` used by `test-affected.sh` |

## Backend (`workspace/backend`)

| Concern | Where |
|---|---|
| App wiring | `app/main.py`: lifespan, background loops, 51 `app.include_router(...)` calls; `install_static_route_index(app)` **must stay last** |
| Routers | `app/routers/*.py` (one per area: `workspaces`, `network`, `agent_profile`, `nodes`, `model_access`, `sharing`, `thread_access`, `workflows`, ...) |
| Services | `app/services/*.py` (routing, delivery, visibility, permissions, push, tokenpay, workflow, ...) |
| Models | `app/models.py` (2k lines, all tables) |
| Migrations | `alembic/versions/NNN_*.py`, linear chain, head `109` (ours); also update `workspace/scripts/insforge-migration/0001_initial_schema.sql` |
| Auth and access | `app/request_auth.py`, `app/access.py`, `app/services/access_model.py`, `permission_cache.py`, `visibility.py` |
| Config | `app/config.py` (env vars: `DATABASE_URL`, `AUTH_MODE`, `IDENTITY_MODE`, `CORS_ORIGINS`, ...) |
| ONM network core (vendored copy) | `openagents/core/` |
| Tests | `tests/` (158 files, SQLite in-memory via `conftest.py`; `postgres` marker needs `TEST_DATABASE_URL`) |

## Agent connector (`packages/agent-connector/src`)

| Concern | Where |
|---|---|
| CLI entry | `cli.js`; long-running process `daemon.js` (3.4k lines) |
| Workspace protocol | `workspace-client.js`: `registerAgent`, `heartbeat`, `sendEvent`, `sendMessage`, `pollMessages`, `pollPending`, `pollControl` (control channel used for stop and similar) |
| Runtime adapters | `adapters/index.js` registry; `adapters/base.js` (2.5k lines, shared turn and queue logic); one file per runtime (`claude.js`, `codex.js`, `opencode*.js`, `gemini.js`, ...) |
| Models | `cli-models.js`, `model-list.js`, `agent-model.js` |
| Credentials | `credential-envelope.js`, `agent-login.js`, `browser-login.js` |
| Tests | `node --test test/*.test.js` |

## Muzmesh code

| Where | What |
|---|---|
| `workspace/frontend/muzmesh/` | `registry.ts` (types, validation), `index.ts` (live registry), `extensions.ts` (enabled list), `hooks.tsx` (nav items, views, slots, settings glue), `model-fields.tsx`, `navigation.ts`, `messages/` (extension strings) |
| `workspace/frontend/muzmesh/{about,reasoning-effort,usage}/` | The first three frontend extensions |
| `workspace/frontend/muzmesh/project-work/`, `workspace/backend/app/muzmesh/team/workflow.py` | [Launch projects](project-demo.md), review queues, assignments and approvals. The fictional demo lives in `project-demo/`. |
| `workspace/backend/app/muzmesh/collab/`, `workspace/frontend/muzmesh/collab/` | Phase 10: agent dispatch limits, delegation status, `@agents`, presence |
| `workspace/frontend/app/[workspaceId]/settings/[section]/page.tsx` | Route for extension settings sections |
| `workspace/backend/app/muzmesh/` | `__init__.py` (router registry), `models.py` (table registry), `about.py`, `usage/` (router, services, providers, models) |
| `workspace/backend/alembic/versions/109_*`, `110_muzmesh_*` | Muzmesh migrations (109: reasoning effort column; 110: usage tables) |
| `packages/agent-connector/src/muzmesh/` | `usage/` (collectors, live, sync) and `runtime-commands/` (bridge, catalog, providers) |
| `workspace/scripts/dev.sh`, `test-affected.sh` | Dev loop and affected tests |
| `muzmesh/ops/muzmesh-ctl` | Stable environment control script (install, update, rollback, backup, status); live copy in `~/MuzMesh/bin` |
| `muzmesh/scripts/` | `regression.py` (baseline gate), `affected-node-tests.js` (connector test selection) |
| `muzmesh/test-baseline.json` | Known failing and flaky tests per suite |
| `muzmesh/` | These docs |
