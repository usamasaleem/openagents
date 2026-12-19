# Customizations

Every Muzmesh change relative to upstream `develop`. Keep it current, because UPSTREAM.md merges use it to check that nothing was lost.

| Change | Files | Branch / status |
|---|---|---|
| Per-agent reasoning effort | UI: `frontend/muzmesh/reasoning-effort/*` (extension, own en-US/zh-CN strings). Upstream: migration `109_member_reasoning_effort`, `models.py`, `routers/workspaces.py`, `routers/network.py`, `lib/api.ts`, `lib/types.ts`, connector adapters | In `muzmesh/workspace` (from `feat/agent-reasoning-effort`, 46864de1c; UI moved onto the extension in Phase 2 M3) |
| Private resume audience guard | `workspace/backend/app/mods/workspace_mod.py` checks resolved visibility and implicit owner, `workspace/backend/tests/test_presence_profile.py` covers both public aliases and outside ownership | Phase 5 M1 |
| Phase 5 M2 team defaults and dispatch | backend/app/services/service_requests.py, backend/app/muzmesh/team/dispatch.py, backend/tests/test_muzmesh_team.py, frontend/components/threads/new-thread-dialog.tsx and new-thread-dialog.test.ts | muzmesh/workspace |
| Department launch workflow | frontend/muzmesh/{project-work,project-demo,team,bots,rail,home}, backend/app/muzmesh/team/{workflow,router}.py, tests/test_muzmesh_workflow.py | Local on muzmesh/studio-floor-rail |
| Phase 5 M3 shared projects | backend/app/muzmesh/team, app/muzmesh/{models,__init__}.py, alembic/versions/112_muzmesh_team_projects.py, tests/test_muzmesh_team.py, frontend/muzmesh/team, extensions.ts and messages. No upstream edits. | muzmesh/workspace |
| Phase 5 M4 explicit bulk sharing | backend/app/muzmesh/team/router.py, tests/test_muzmesh_team.py, frontend/muzmesh/team and messages. No upstream edits. | muzmesh/workspace |
| Phase 6 M1 local development companion | packages/agent-connector/{package.json,package-lock.json,bin/mm-dev.js,src/muzmesh/development/index.js,test/muzmesh-development.test.js} | muzmesh/workspace |
| Phase 6 M2 owner-only development reports and viewer | packages/agent-connector/src/daemon.js and test/muzmesh-development.test.js, workspace/backend/app/routers/nodes.py and tests/test_muzmesh_development.py, workspace/frontend/lib/api.ts and muzmesh/{extensions.ts,development,messages/en-US.ts,messages/zh-CN.ts} | muzmesh/workspace |
| Phase 6 M3 verify local workflows and approval gates | packages/agent-connector/src/muzmesh/development/index.js and test/muzmesh-development.test.js. No new upstream hooks. | muzmesh/workspace |
| Native dev loop | `workspace/scripts/dev.sh`, `workspace/scripts/test-affected.sh`, `workspace/backend/requirements-dev.txt` | `muzmesh/workspace` (new files only) |
| Cloudflare Access sign-in (replaces Firebase for the team) | Backend `app/muzmesh/access/*` (`POST /v1/muzmesh/auth/cloudflare`, off unless `MUZMESH_CF_ACCESS_*` are set), `tests/test_muzmesh_access.py`. Frontend `muzmesh/access/cloudflare-login.ts` | `muzmesh/workspace` |
| Cloudflare-fronted local hosting | `muzmesh/ops/muzmesh-ctl` (R2 off-site backups, start-at-boot units, gated tunnel), `muzmesh/ops/retention.py` + `test_retention.py`; connector opt-in `src/muzmesh/access/cf-headers-preload.js` + `test/muzmesh-access-headers.test.js`. No upstream file changed | `muzmesh/workspace` (new files only) |
| Stable team environment (local) | `muzmesh/ops/muzmesh-ctl`; runtime state in `~/MuzMesh` (outside git). No upstream file changed | `muzmesh/workspace` (new files only) |
| Regression gate and connector test selection | `muzmesh/scripts/regression.py`, `muzmesh/scripts/affected-node-tests.js`, `muzmesh/test-baseline.json`; wired into `test-affected.sh`; one new test at the end of `packages/agent-connector/test/usage-monitoring.test.js` (usage fingerprints had no test) | `muzmesh/workspace` (new files only) |
| Saved browser per agent (local, free; off unless `MUZMESH_BROWSER_PROFILES_DIR` is set) | `workspace/backend/app/muzmesh/browser_profiles.py`, `tests/test_muzmesh_browser_profiles.py`. Upstream hooks: `app/browser.py`, `app/routers/browser.py`; `muzmesh/ops/muzmesh-ctl` runs one backend worker because local tabs live in process memory | `experimental` |
| Mini computer per agent (free Linux desktop in Docker; none until one is made) | `muzmesh/computer/*`, backend `app/muzmesh/computer/`, `tests/test_muzmesh_computer.py`, frontend `muzmesh/computer/`, connector `src/muzmesh/computer/`. Upstream hooks: `adapters/workspace-prompt.js`, `settings/general/page.tsx` | `experimental` |
| Resume requests a restart cut off | `packages/agent-connector/src/muzmesh/resume-turns/`, `test/muzmesh-resume-turns.test.js`; one-line installs at the end of `adapters/claude.js` and `adapters/codex.js` | `experimental` |
| Docker dev backend uses uv + cache mount | `workspace/backend/backend.Dockerfile` | `muzmesh/workspace` (small edit; dev image only, production Dockerfile untouched) |
| Muzmesh docs | `muzmesh/*` | `muzmesh/workspace` (new folder) |
| Extension registry (frontend) | new: `workspace/frontend/muzmesh/*`, `app/[workspaceId]/settings/[section]/page.tsx` | `muzmesh/workspace` |
| AI usage monitoring | Frontend `muzmesh/usage/*` (view `ext:usage`, 4 slot widgets, strings in `muzmesh/messages/*`). Backend `app/muzmesh/usage/*` (router `/v1/usage/*`, tables `muzmesh_usage_*`, migration `110_muzmesh_usage_monitoring`). Connector `src/muzmesh/usage/*` | `muzmesh/workspace` (ported from checkpoint `usage`, Phase 2 M4) |
| Runtime command bridge (connector side) | `packages/agent-connector/src/muzmesh/runtime-commands/*` (bridge, catalog, Claude/Codex/OpenCode providers); hooks in `adapters/base.js` (`command.run` / `commands.list` control actions, per-thread overrides), `claude.js`, `codex.js`, `opencode.js`, `opencode-acp.js` | `muzmesh/workspace` (ported from checkpoint `cmd-bridge`, Phase 2 M4b). **Not reachable from the UI yet:** needs a server endpoint and composer UI (next milestone) |
| Automatic account fallback | `packages/agent-connector/src/muzmesh/account-fallback` (installed by one line at the end of `adapters/claude.js` and `adapters/codex.js`; `claude.js` also keeps a backup account's rate limits out of the main account's usage card). **Off unless** the agent's env sets `MUZMESH_FALLBACK_ACCOUNTS` to other signed-in config folders (`CLAUDE_CONFIG_DIR` folders for Claude, `CODEX_HOME` folders for Codex, comma separated). On a usage limit the message reruns on the next account and the thread says so; the main account returns after its reset. Guest turns never use backups. List only your own accounts. | `experimental` |
| Default agent for unaddressed messages | `backend/app/muzmesh/default_agent.py`, called from the no-routing-model branch of `mods/workspace_mod.py`. **Off unless** `MUZMESH_DEFAULT_AGENT` is set in the server env (one agent name, or several in order). An explicit mention and a conversation already under way still win. | `experimental` |
| Agent names are per workspace | `packages/agent-connector/src/muzmesh/agent-names.js`, hooks in `daemon.js` (node commands, roster, display-name sync, adapter `agentName`, session import). A second workspace can reuse a name: the device entry gets a suffix and keeps the typed name in `as`. Local `agn` commands use the device name. | `experimental` |
| Workspace browser switch | `frontend/muzmesh/browser/browser-card.tsx` (one line in the General settings page, strings `mzBrowser.*`); `adapters/base.js` re-reads the setting every minute; `muzmesh/ops/muzmesh-ctl` installs Playwright's Chromium on each update. | `experimental` |
| Rich replies (`openagents-ui` blocks) | new: `frontend/muzmesh/rich/*`, `backend/app/muzmesh/rich/*`, `tests/test_muzmesh_rich.py`, strings in `muzmesh/messages/*`. Upstream hooks: `markdown-content.tsx`, `agent-message-row.tsx`, `services/thread_collaboration.py`. See `PHASE11-RICH-RESPONSES.md` | `main` |
| Artifact revisions | new: `backend/app/muzmesh/artifacts/*`, migration `115_muzmesh_artifact_revisions`, `tests/test_muzmesh_artifacts.py`, `frontend/muzmesh/artifacts/*`, slot `artifact-actions`, strings `artifactHistory.*`. See `PHASE12-ARTIFACTS.md` | `main` |
| AI employees | new: `backend/app/muzmesh/employees/*`, migration `117_muzmesh_ai_employees`, `tests/test_muzmesh_employees.py`, `frontend/muzmesh/employees/*`, slots `agent-settings`, `routine-details`, `routines-header`, strings `employees.*`. See `PHASE14-AI-EMPLOYEES.md` | `main` |
| Operations | new: `backend/app/muzmesh/ops/*` (request-id middleware and log filter added in `register()`), migration `118_muzmesh_ops`, `tests/test_muzmesh_ops.py`, `frontend/muzmesh/ops/*`, settings section `muzmesh-ops`, slot `app-background` (error reporter), strings `ops.*`. See `PHASE15-RELEASE.md` | `main` |
| Collaborative artifacts | `backend/app/muzmesh/artifacts/{merge,collab}.py`, comments and proposals in `router.py`, migration `116_muzmesh_artifact_collaboration`, `tests/test_muzmesh_artifact_collab.py`, `frontend/muzmesh/artifacts/comments.tsx`. See `PHASE13-COLLABORATIVE-ARTIFACTS.md` | `main` |
| Extension registry (backend) | new: `workspace/backend/app/muzmesh/*`, `tests/test_muzmesh_extensions.py` | `muzmesh/workspace` |

## Hooks in upstream files (each marked `Muzmesh` in a comment)

On a merge conflict in one of these, keep upstream's change and re-add the hook line.

| File | Hook |
|---|---|
| `frontend/components/chat/markdown-content.tsx` | an `openagents-ui` fence renders through `RichFence`, with the plain code block as fallback; `plainFences` stops nesting |
| `frontend/components/chat/agent-message-row.tsx` | `RichReplyProvider` around the message body, so buttons and forms can draft a reply |
| `backend/app/services/thread_collaboration.py` | `add_format_hint(event, targets)` at the end of `apply_instructions` |
| `backend/app/routers/files.py` | PUT content: `ensure_baseline` before and `snapshot` after the write; `/files/base64`: `revise_upload` returns early when an agent rewrites a name in its thread; downloads add `Content-Security-Policy: sandbox` |
| `frontend/components/artifacts/artifact-panel.tsx` | `<ExtensionSlot name="artifact-actions" props={{ fileId, onChanged: reload }} />` after the file actions; `reload` bumps the preview |
| `backend/app/routers/files.py` (Phase 13) | PUT content: file row lock; a stale `base_sha256` goes to `merge_stale_save` (409 with diff on overlap); response adds `merged` |
| `frontend/lib/api.ts`, `components/files/use-preview-content.ts` | `updateFileContent` returns `merged`; a merged save reloads the text and says it was combined |
| `frontend/components/artifacts/message-artifacts.tsx`, `components/chat/message-attachments.tsx` | `<InlineHtml>` (muzmesh/artifacts/inline-html.tsx) in place of an HTML file's card (one card with reload, full screen, open in panel; the old card is its fallback): the page runs in the message in an opaque-origin sandbox and sizes itself |
| `frontend/components/chat/markdown-image.tsx`, `components/chat/markdown-content.tsx` | an image or link pointing at a path on the agent's computer renders `<LocalFileNotice>` (muzmesh/artifacts/local-file.tsx) with "Ask to share it" instead of a broken image or dead link |
| `backend/app/main.py` (routine scheduler) | after the tick claim and busy/backoff checks: `if _mz_employee_gate(db, workspace, rt, agent_name, now): continue`; fire payload gets `run_key` (`due_ms` added to the materialized row) |
| `backend/app/services/thread_collaboration.py` | `add_duty_hint(event, targets, context)` after the rich-replies hint |
| `frontend/components/agents/agent-profile-panel.tsx` | `<ExtensionSlot name="agent-settings" props={{ agent }} />` after the usage card (not for cloud agents) |
| `frontend/components/routines/routine-details.tsx` | `<ExtensionSlot name="routine-details" props={{ routineId, agent }} />` under Run now / Pause |
| `frontend/components/routines/routine-list.tsx` | `<ExtensionSlot name="routines-header" />` beside Create routine (wrapped in a flex group) |
| `backend/app/main.py` (lifespan) | with the other background jobs: `background_tasks.append(asyncio.create_task(_mz_retention()))` (message retention sweep, `app/muzmesh/ops`) |
| `backend/app/main.py` (lifespan) | next to it: `background_tasks.append(asyncio.create_task(_mz_sites()))` (website monitor, `app/muzmesh/websites/monitor.py`) |
| `frontend/components/layout/wrapper.tsx` | `<ExtensionSlot name="app-background" />` after both `<ImportSessionsHost />` (desktop and phone), for invisible extension work: error reporter, presence heartbeat |
| `frontend/lib/web-projects.ts` (`projectDisplayName`) | drops the agent `YYYYMMDD_HHMMSS_` prefix from the shown file name, so chat cards, artifact strip, artifact panel and Files all show the same name |
| `frontend/components/layout/wrapper.tsx` | the app title bar also shows on Manage Agents (`viewMode !== 'connect'` removed) |
| `frontend/components/layout/app-header.tsx` | `VIEW_TITLE_KEYS.connect` = `nav.manageAgents`, matching the button |
| `backend/app/main.py` | `register_muzmesh(app)` just before `install_static_route_index(app)` |
| `frontend/lib/openagents-auth-context.tsx` | import of `muzmesh/access/cloudflare-login`; `isDomain` also true for `isAccessHost`; one early block that signs in through Cloudflare Access (only in a `NEXT_PUBLIC_CF_ACCESS=1` build, never on loopback) |
| `frontend/lib/api-base.ts` | `getProjectPreviewUrl`: `NEXT_PUBLIC_DIRECT_API_BASE=same-origin` keeps preview frames on the page's origin (unset = upstream behaviour) |
| `frontend/components/layout/layout-context.tsx` | `ViewMode` union gains `ExtensionViewMode` (`ext:<id>`) |
| `frontend/components/layout/nav-main.tsx` | `useExtensionNavItems({ hasAgents })` appended to `items` |
| `frontend/components/layout/nav-rail.tsx` | `useExtensionNavItems({ hasAgents: true })` appended to `items`; `<ExtensionSlot name="nav-rail-footer" />` in the footer above Search, capped at 40vh |
| `frontend/components/layout/nav-rail.tsx` (2026-12-19) | `studio` no longer needs `showLabels`: `StudioRail` renders open and collapsed (`compact={!showLabels}`); `style={{'--sidebar':'#000'}}` on the Sidebar when `studio` (workspace brand black) |
| `frontend/components/layout/mobile-header.tsx` (2026-12-19) | Drawer body is `<StudioDrawer fallback={upstream NavSecondary + NavMain + NavAgents} />` (`muzmesh/rail/studio-drawer.tsx`) so phones get the same sidebar; Manage Agents moved into the fallback, as the desktop studio rail has no such button |
| `frontend/components/layout/wrapper.tsx` | `<ExtensionViews viewMode visited />` after the core views |
| `frontend/components/layout/mobile-shell.tsx` | `isExtensionViewMode(viewMode) ? <ExtensionView />` branch |
| `frontend/components/layout/app-header.tsx` | `extensionTitle ?? t(VIEW_TITLE_KEYS[viewMode])` |
| `frontend/components/settings/settings-nav.tsx` | extension sections merged into the Personal/Workspace groups; optional `label` on `Section` |
| `frontend/components/settings/admin-context.tsx` | `canAccessSettingsSection` allows `access: 'member'` extension sections |
| `frontend/components/agents/agent-profile-model-card.tsx` | `<ModelFieldExtensions m={m} />` under the model picker |
| `frontend/components/agents/use-agent-model-options.ts` | `...modelChangeExtras(...)` in the model PATCH; returns `agent, refreshWorkspace` |
| `frontend/components/chat/chat-input.tsx` | `<ExtensionSlot name="composer" />` (props: `agent`, and `channel` so a multi-agent thread shows one usage chip per agent); slash commands: `useSlashCommands(...)` call, `slash.onKeyDown(e)` at the top of `handleKeyDown`, `slash.trySubmit(trimmed)` in `handleSend`, `{slash.overlay}` above the mention menu (4 one-line hooks into `muzmesh/commands`, which also provides the agent picker and `$` Codex skills); `lib/control-messages.ts` hides `runtime_catalog` messages; the @ picker also offers agents outside the thread, and `insertMentionItem` adds that agent to the thread (`addThreadParticipants`) before mentioning it |
| `frontend/next.config.mjs` | One line: `typescript.ignoreBuildErrors` when `MUZMESH_TYPECHECKED=1`, set only by `muzmesh ship` after its own incremental typecheck; and from `MUZMESH_BUILD_ROOT` (deploy builds only): `outputFileTracingRoot`, `turbopack.root` and the Turbopack build cache (`experimental.turbopackFileSystemCacheForBuild`). |
| `frontend/components/chat/use-composer-mentions.ts`, `composer-mention-menu.tsx` | @ picker lists online agents not yet in the thread (only when the viewer `can_add_agents`, never in a DM) and marks them "Add agent"; `addableAgents` tells chat-input which picks must join the thread first. The server still decides whether the add is allowed. Best available: `useAgentHeadroom`/`pickBest`/`bestFirst` from `muzmesh/usage/best-available` rank pickable agents per runtime by provider-reported subscription room (`@best` lists every candidate), the menu shows `<AgentRoomBadge>` per agent, and chat-input passes `headroom`/`best` through (2 props). |
| `frontend/components/connect/node-agent-item.tsx` | action row `flex-wrap` and card `min-w-0` so a narrow card wraps instead of overflowing |
| `frontend/components/agents/agent-usage-card.tsx` | quota block wrapped in `<ExtensionSlot name="agent-usage" fallback={...} />` |
| `frontend/components/agents/service-directory.tsx` | `<ExtensionSlot name="agent-directory" />` |
| `backend/app/mods/workspace_mod.py` (collaboration) | two hooks: `collab/guard.bound(...)` before `target_agents` is set on agent messages, and `collab/team_wide.everyone(...)` for `@agents` |
| `frontend/components/chat/chat-view-header.tsx`, `agent-message-row.tsx` | `<ExtensionSlot name="thread-header" />` (online teammates, task tree) and `<ExtensionSlot name="handoff-status" />` |
| `frontend/components/chat/handoff-card.tsx`, `frontend/lib/handoff.ts` | show the handoff's expected deliverable |
| `frontend/components/chat/chat-input.tsx`, `use-composer-mentions.ts`, `composer-mention-menu.tsx` (collaboration) | `@agents` item in the picker |
| connector `src/tools-v11/presence-handoff.js` | optional `expected_output` and `deadline_minutes` on `workspace_handoff` |
| `frontend/components/layout/search-menu.tsx` | `...extensionPages` in the search palette's pages; `<PaletteActions run={run} />` adds the Actions group (new thread, Home; the theme actions were removed 2026-12-19, the app is dark only) from `muzmesh/palette.tsx` |
| `frontend/components/layout/use-desktop-workspace-state.ts` | saved `ext:` views restore on reload |
| `frontend/components/layout/layout-context.tsx` (2nd hook) | `useEffect(() => setExtensionNavigator(openView))` so widgets can open views |
| `frontend/lib/api.ts` | public `extensionRequest()` so extensions don't add methods to the API class |
| `frontend/lib/i18n/messages/{en-US,zh-CN}.ts` | `...muzmeshMessagesEnUS` / `ZhCN` spread first in the dictionary |
| `backend/app/models.py` | last line imports `app.muzmesh.models` (extension tables join `Base.metadata`) |
| `backend/app/routers/nodes.py` | `usage_refresh` in `ALLOWED_COMMAND_ACTIONS` |
| `backend/app/services/push.py` | four `usage_*` alert reasons map to the `usageAlerts` preference |
| connector `src/daemon.js`, `src/workspace-client.js`, `adapters/claude.js`, `adapters/codex.js` | usage sync and live usage reporting (from the WIP, unchanged except the `src/muzmesh/usage` path) |
| `frontend/desktop/app.tsx` | `settingsRoute('/:workspaceId/settings/:section', ...)` after every core section |
| `frontend/styles/globals.css` (2026-12-19) | `@import '../muzmesh/theme/app.css'` after the shadcn import: workspace brand mapped onto the shadcn variables. It must be imported here: the cascade-layers polyfill in `postcss.config.js` boosts unlayered rules per file, so a separately imported sheet loses to `.dark` and to Tailwind utilities. The desktop build gets it through its globals import |
| `frontend/app/layout.tsx` (2026-12-19) | `ThemeProvider forcedTheme="dark" enableSystem={false}`: the app is dark only |
| `frontend/desktop/app.tsx` (2026-12-19) | same `forcedTheme="dark"` on the desktop ThemeProvider |
| `frontend/components/ui/sonner.tsx` (2026-12-19) | toaster uses `forcedTheme ?? theme` so toasts follow the forced dark theme |
| `frontend/components/layout/user-menu.tsx` (2026-12-19) | theme submenu hidden behind `DARK_ONLY` (`muzmesh/theme/dark-only.ts`) |
| `frontend/components/layout/layout-context.tsx` (3rd hook) | `RAIL_WIDTH_EXPANDED` 208 → 232 for the studio rail |
| `frontend/components/chat/chat-view.tsx` | `id="mm-chat"` and `studio.thread` class on the conversation; an empty DM with an agent shows `<BotWelcome>` (`muzmesh/chats/studio-chat.tsx`), which can draft the first message |
| `frontend/components/chat/chat-view-header.tsx` (2nd hook) | studio header marker; a DM with an agent shows `<ChatStone>` instead of `DmAvatars` |
| `frontend/components/chat/chat-view-empty.tsx` | when the user can start a thread, `<TeamStarter>` (`muzmesh/bots/team-starter`) replaces the empty state |
| `frontend/components/chat/human-message-row.tsx` | `data-own-message` on the user's own messages (styled by `muzmesh/chats/studio-chat.module.css`) |
| `frontend/components/threads/thread-list.tsx` | the plain "all" list groups chats by need (`muzmesh/chats/by-need.ts`, `use-need.ts`); number shortcuts are off in that view |
| `frontend/components/layout/search-menu.tsx` (2nd hook, 2026-12-19) | `trigger` prop (default true); `trigger={false}` mounts the ⌘K palette without its sidebar button |
| `frontend/components/layout/nav-rail.tsx` (2026-12-19, step 2) | `<SearchMenu trigger={!studio} />`: the palette stays mounted in studio mode (⌘K was dead there); the studio rail has its own search button |
| `frontend/components/layout/app-header.tsx` (2nd hook) | `useWorkTabs(viewMode)` (`muzmesh/rail/work.tsx`): on Tasks, Projects and What we owe the Work tabs replace the title, and the title slot is hidden so a view's portalled title can't cover them; on Playbooks, Skills, Knowledge and Schedules the Playbook tabs show and the slot stays (its headings visually hidden) so the views' portalled actions such as New playbook remain |
| `frontend/components/layout/app-header.tsx` (3rd hook) | `isOnboarding` also requires no non-builtin agents: with bots, even offline ones, an empty Chats shows the team starter, so it is titled Chats, not Onboarding |
| `frontend/components/layout/mobile-header.tsx` (step 2) | `<SearchMenu trigger={false} />` (⌘K on phones, opened by the drawer's search button); `useStudioTabs()` replaces the bottom tabs with Today, Chats, Work, Team once the team has bots; `useWorkTabs(viewMode, true)` takes the logo and name's place on Work views |

## Work in progress, preserved but not merged

| Work | Where | Checkpoint |
|---|---|---|
| Runtime command bridge (uncommitted) | worktree `~/openagents-dev/openagents-cmd-bridge`, branch `feat/runtime-command-bridge`. **Ported into `muzmesh/workspace` in Phase 2 M4b**; the old worktree can be retired once you confirm | `checkpoint/2026-12-17/cmd-bridge` |
| Usage monitoring (uncommitted) | `~/openagents-dev/openagents-usage`, `feat/usage-monitoring`. **Ported into `muzmesh/workspace` in Phase 2 M4**; the old worktree can be retired once you confirm | `checkpoint/2026-12-17/usage` |
| Reasoning effort rebased on newer develop (uncommitted) | `~/openagents-dev/openagents-today`, `local/effort-today` | `checkpoint/2026-12-17/effort-today` |

The checkpoint branches are commit snapshots that include untracked files. The working trees were left exactly as they were.

## Why some reasoning-effort code stays in upstream files

The server and connector parts ride OpenAgents' existing model path: the `workspace_members` row, `PATCH /members/{name}`, the `model.set` control event and the CLI adapters. Moving them out would duplicate that path, which costs more on every upstream merge than the few lines it saves. The UI is fully in the extension.

## Where reasoning effort meets the command bridge

Both set Claude Code's `--effort` and Codex's `model_reasoning_effort`. Order: a thread's `/effort` choice, then the agent's saved effort, then the CLI default. Only one flag is passed (tests in `test/reasoning-effort.test.js`, bottom section). The Claude respawn check stays keyed on the saved workspace values, as both original branches had it; the bridge applies thread changes to a live process itself.
| `packages/agent-connector/src/adapters/response-artifacts.js`, `adapters/base.js` (agentName), `src/muzmesh/response-media/` | the connector uploads images, PDFs and data files an agent links or embeds from its own folders (working dir, ~/.openagents/agents/<name>) and rewrites the link to `/v1/files/ID`, so screenshots show in the thread instead of the "saved on the agent's computer" notice |
| `packages/agent-connector/src/adapters/claude.js` (stop), `adapters/workspace-prompt.js`, `src/muzmesh/work-rules.js`, `src/muzmesh/resume-turns` | restart notice only for threads that were mid-turn; house rules added to every agent prompt; the resume journal is never written by test runs |
| `backend/app/muzmesh/lessons/`, `app/muzmesh/__init__.py`, `frontend/muzmesh/lessons/`, `app/[workspaceId]/settings/general/page.tsx`, `packages/agent-connector/src/muzmesh/lessons/`, `adapters/workspace-prompt.js`, `adapters/claude.js` (hook) | Lessons (self-learning): a review of new chats (at most every 3h, one Haiku call, backup account) saves rules and project facts that are added to every agent's prompt. Safe items apply on their own; passwords/money/delete/deploy/permission items wait for a person (Settings > General, where anything can be removed). File store in MUZMESH_LESSONS_DIR, no migration. MUZMESH_LEARN=0 turns learning off, MUZMESH_LEARN_AUTO=0 asks for approval. Recipes: praising a result ("perfect") saves how it was done, for every agent. Approving or removing needs a signed-in person (public address); on the local address the card is read-only |
| `backend/app/muzmesh/jobs/` (catalog.json adapted from cobusgreyling/grok-bot-templates, MIT), `app/muzmesh/__init__.py`, `frontend/muzmesh/jobs/`, `extensions.ts`, `packages/agent-connector/src/muzmesh/jobs/`, `adapters/workspace-prompt.js`, `adapters/claude.js` (hook) | Jobs: pick one of 43 ready job descriptions for an agent (agent settings); added to its prompt. Only a catalog id is accepted. Stored beside lessons, no migration |
| `backend/app/muzmesh/agui/`, `app/muzmesh/__init__.py` | Open protocols in front of the agents, no existing files edited: AG-UI (`POST /v1/muzmesh/agui/{agent}`, SSE), A2A HTTP+JSON (agent card, `message:send`, `message:stream`), MCP server (`POST /v1/muzmesh/mcp`, tool `ask_agent`). All call this app in process with the caller's own credentials |
| `frontend/components/chat/thread-live-browser.tsx`, `chat-view.tsx`, `frontend/muzmesh/browser/use-browser-window.tsx` | the thread's floating browser can be resized (left, bottom, corner; double-click resets) or docked as a column beside the conversation; size and dock state saved per device |
| `frontend/components/chat/chat-view.tsx`, `frontend/muzmesh/queue/queued-strip.tsx` | messages waiting for a busy agent show above the chat box with Edit (take back into the box) and Cancel, instead of only in the side Queue tab |
| `packages/agent-connector/src/adapters/claude.js`, `src/muzmesh/guard/` | Claude agents get a Bash PreToolUse hook (`--settings`) that refuses `open`, `osascript`, `xdg-open` etc., and every agent type gets stand-in `open`/`osascript`/`xdg-open`/`gio` first on its PATH (`guard/shims`, set in `adapters/base.js`), so nothing opens on the host Mac's screen; `MUZMESH_ALLOW_GUI=1` on an agent lifts it |
| `frontend/components/chat/message-model.ts`, `agents/base.js`, `backend/app/muzmesh/accounts/`, `frontend/muzmesh/accounts/`, `components/chat/chat-view-header.tsx` | replies and agent settings show which Claude/Codex account answered (main or backup N), no emails |
