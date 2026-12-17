# Customizations

Every Muzmesh change relative to upstream `develop`. Keep it current, because UPSTREAM.md merges use it to check that nothing was lost.

| Change | Files | Branch / status |
|---|---|---|
| Per-agent reasoning effort | UI: `frontend/muzmesh/reasoning-effort/*` (extension, own en-US/zh-CN strings). Upstream: migration `109_member_reasoning_effort`, `models.py`, `routers/workspaces.py`, `routers/network.py`, `lib/api.ts`, `lib/types.ts`, connector adapters | In `muzmesh/workspace` (from `feat/agent-reasoning-effort`, 46864de1c; UI moved onto the extension in Phase 2 M3) |
| Native dev loop | `workspace/scripts/dev.sh`, `workspace/scripts/test-affected.sh`, `workspace/backend/requirements-dev.txt` | `muzmesh/workspace` (new files only) |
| Docker dev backend uses uv + cache mount | `workspace/backend/backend.Dockerfile` | `muzmesh/workspace` (small edit; dev image only, production Dockerfile untouched) |
| Muzmesh docs | `muzmesh/*` | `muzmesh/workspace` (new folder) |
| Extension registry (frontend) | new: `workspace/frontend/muzmesh/*`, `app/[workspaceId]/settings/[section]/page.tsx` | `muzmesh/workspace` |
| Extension registry (backend) | new: `workspace/backend/app/muzmesh/*`, `tests/test_muzmesh_extensions.py` | `muzmesh/workspace` |

## Hooks in upstream files (each marked `Muzmesh` in a comment)

On a merge conflict in one of these, keep upstream's change and re-add the hook line.

| File | Hook |
|---|---|
| `backend/app/main.py` | `register_muzmesh(app)` just before `install_static_route_index(app)` |
| `frontend/components/layout/layout-context.tsx` | `ViewMode` union gains `ExtensionViewMode` (`ext:<id>`) |
| `frontend/components/layout/nav-main.tsx` | `useExtensionNavItems({ hasAgents })` appended to `items` |
| `frontend/components/layout/nav-rail.tsx` | `useExtensionNavItems({ hasAgents: true })` appended to `items` |
| `frontend/components/layout/wrapper.tsx` | `<ExtensionViews viewMode visited />` after the core views |
| `frontend/components/layout/mobile-shell.tsx` | `isExtensionViewMode(viewMode) ? <ExtensionView />` branch |
| `frontend/components/layout/app-header.tsx` | `extensionTitle ?? t(VIEW_TITLE_KEYS[viewMode])` |
| `frontend/components/settings/settings-nav.tsx` | extension sections merged into the Personal/Workspace groups; optional `label` on `Section` |
| `frontend/components/settings/admin-context.tsx` | `canAccessSettingsSection` allows `access: 'member'` extension sections |
| `frontend/components/agents/agent-profile-model-card.tsx` | `<ModelFieldExtensions m={m} />` under the model picker |
| `frontend/components/agents/use-agent-model-options.ts` | `...modelChangeExtras(...)` in the model PATCH; returns `agent, refreshWorkspace` |
| `frontend/desktop/app.tsx` | `settingsRoute('/:workspaceId/settings/:section', ...)` after every core section |

## Work in progress, preserved but not merged

| Work | Where | Checkpoint |
|---|---|---|
| Runtime command bridge (uncommitted) | worktree `~/openagents-dev/openagents-cmd-bridge`, branch `feat/runtime-command-bridge` | `checkpoint/2026-12-17/cmd-bridge` |
| Usage monitoring (uncommitted) | `~/openagents-dev/openagents-usage`, `feat/usage-monitoring` | `checkpoint/2026-12-17/usage` |
| Reasoning effort rebased on newer develop (uncommitted) | `~/openagents-dev/openagents-today`, `local/effort-today` | `checkpoint/2026-12-17/effort-today` |

The checkpoint branches are commit snapshots that include untracked files. The working trees were left exactly as they were.

## Why some reasoning-effort code stays in upstream files

The server and connector parts ride OpenAgents' existing model path: the `workspace_members` row, `PATCH /members/{name}`, the `model.set` control event and the CLI adapters. Moving them out would duplicate that path, which costs more on every upstream merge than the few lines it saves. The UI is fully in the extension.
