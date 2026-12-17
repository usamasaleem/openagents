# Customizations

Every Muzmesh change relative to upstream `develop`. Keep it current, because UPSTREAM.md merges use it to check that nothing was lost.

| Change | Files | Branch / status |
|---|---|---|
| Per-agent reasoning effort | migration `109_member_reasoning_effort`, `models.py`, `routers/workspaces.py`, `routers/network.py`, connector adapters, `agent-profile-model-card.tsx`, `lib/reasoning-effort.ts` | In `muzmesh/workspace` (from `feat/agent-reasoning-effort`, commit 46864de1c) |
| Native dev loop | `workspace/scripts/dev.sh`, `workspace/scripts/test-affected.sh`, `workspace/backend/requirements-dev.txt` | `muzmesh/workspace` (new files only) |
| Docker dev backend uses uv + cache mount | `workspace/backend/backend.Dockerfile` | `muzmesh/workspace` (small edit; dev image only, production Dockerfile untouched) |
| Muzmesh docs | `muzmesh/*` | `muzmesh/workspace` (new folder) |

## Work in progress, preserved but not merged

| Work | Where | Checkpoint |
|---|---|---|
| Runtime command bridge (uncommitted) | worktree `~/openagents-dev/openagents-cmd-bridge`, branch `feat/runtime-command-bridge` | `checkpoint/2026-12-17/cmd-bridge` |
| Usage monitoring (uncommitted) | `~/openagents-dev/openagents-usage`, `feat/usage-monitoring` | `checkpoint/2026-12-17/usage` |
| Reasoning effort rebased on newer develop (uncommitted) | `~/openagents-dev/openagents-today`, `local/effort-today` | `checkpoint/2026-12-17/effort-today` |

The checkpoint branches are commit snapshots that include untracked files. The working trees were left exactly as they were.
