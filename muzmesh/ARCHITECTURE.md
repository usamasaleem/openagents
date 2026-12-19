# Architecture

How the system fits together, and how Muzmesh customisations attach to it. File locations are in CODEMAP.md.

## Runtime picture

```
 Browser / desktop launcher (Electron)
        │  HTTPS (NEXT_PUBLIC_API_URL)
        ▼
 workspace/frontend (Next 16) ──► workspace/backend (FastAPI) ──► Postgres (SQLite in dev)
                                        ▲
                                        │  HTTPS polling: messages, pending work, control, heartbeat
                                        │
                 packages/agent-connector daemon (on each person's machine)
                        │ spawns and drives
                        ▼
               Claude Code / Codex / OpenCode / ... (local CLIs, local credentials)
```

- **Agents run on the member's own machine.** Their subscription credentials stay local. The backend stores per-agent settings (model, reasoning effort) and relays messages. This is why Phase 4 account and usage features must be connector-side first, with the backend storing only metadata and provider-reported numbers.
- **The connector polls the backend.** It makes no inbound connections. Settings reach it through the network router's agent config, and stop-style commands go through the control channel (`pollControl`). Native runtime commands (Phase 4) should use that control channel, not chat text.
- **Web and desktop share one frontend.** Any new route needs a matching entry in `desktop/router.tsx`, enforced by `routes-parity.test.ts`.

## Extension model (Phase 2, complete)

A few small registries instead of a plugin framework. Upstream files only call them, one line each (all listed in CUSTOMIZATIONS.md). Muzmesh code lives in its own folders: `workspace/frontend/muzmesh/`, `workspace/backend/app/muzmesh/`, `packages/agent-connector/src/muzmesh/`.

### Built

| Extension point | How an extension uses it | First user |
|---|---|---|
| Views with nav items (sidebar, rail, mobile, search palette, restore on reload) | `views: [{ id, label, icon, component }]` → mode `ext:<id>` | usage |
| Settings sections | `settings: [{ slug, label, icon, component, group, access }]` → `/<ws>/settings/<slug>` (web and desktop) | about |
| Widget slots | `slots: { composer, 'nav-rail-footer', 'thread-header', 'handoff-status', 'agent-usage', 'agent-directory' }` (typed props, `<ExtensionSlot>`) | usage, collab |
| Agent model fields | `modelFields: [{ id, component, onModelChange }]` | reasoning-effort |
| Strings (en-US, zh-CN) | add a namespace to `muzmesh/messages/*`; `t('<ns>.key')`, plurals and `MessageKey` types work as for core | usage |
| API calls | `workspaceApi.extensionRequest<T>(path, init)` from the extension's own `api.ts` | usage |
| Opening a view from a widget | `openExtensionView(id)` (`muzmesh/navigation.ts`) | usage |
| Backend routes | `ROUTERS` in `app/muzmesh/__init__.py` (lazy `"module:attr"`) | about, usage |
| Backend tables | models in `app/muzmesh/<ext>/models.py`, listed in `app/muzmesh/models.py`; tables `muzmesh_*`; normal alembic migration | usage (migration 110) |
| Node commands | add the action to `ALLOWED_COMMAND_ACTIONS` (one line) | usage (`usage_refresh`) |
| Push notification reasons | map in `services/push.py` | usage alerts |
| Connector runtime commands | `src/muzmesh/runtime-commands/` providers per runtime; `command.run` / `commands.list` control actions | command bridge |
| Execution targets (personal now, cloud reserved) | `app/muzmesh/execution/targets.py` `RESOLVERS`; status via `/v1/muzmesh/execution` | execution (see PHASE4-EXECUTION.md) |
| Connector usage reporting | `src/muzmesh/usage/` collectors, live reporting, sync | usage |

### Deferred on purpose (the "two real users" rule)

| Point from the Phase 2 brief | Why not now | Where it will come from |
|---|---|---|
| Dashboard widgets | No dashboard exists yet. Widget slots are the mechanism; a `dashboard` slot is one entry in `SlotProps`. | Phase 8 (custom dashboards); the usage widget is the first tenant |
| Model providers, account management | These are Phase 4 features with credential and permission design; a registry before that would guess the shape. | Phase 4 accounts, on top of the connector's credential envelope |
| Workflows | OpenAgents already has workflows (`components/workflows`, `services/workflow.py`); extend those rather than add a parallel registry. | Phase 7 business modules |
| Backend event handling | No extension needs to react to core events yet; usage is fed by the connector. | First extension that needs it gets `app/muzmesh/events.py` (in-process subscribers) |
| Themes and UI components | Upstream's shadcn `components/ui` and `next-themes` are the component and theme layer; extensions import them directly. | Phase 8 design system work |
| Runtime commands from the UI | Needs a server endpoint with a permission rule (who may run commands on whose agent). | Phase 4 start, DEEP |

Rules:
- Prefer an existing OpenAgents component or API before adding a registry. Add a registry only once two or more features need it.
- Every hook is listed in CUSTOMIZATIONS.md, so an upstream merge conflict points straight at it.
- Custom tables go in normal alembic migrations with a `muzmesh_` table prefix. Schema changes to upstream tables are allowed only when unavoidable, and must be nullable and backward compatible (like `reasoning_effort`).
- Permissions are always checked on the backend through the existing access services. The frontend only hides what the backend would already refuse.

## Long-term capabilities

Configuration-driven UI, schema-driven settings, dynamic loading, generators, indexing, incremental builds, regression testing, in-app AI customization and approved previews all sit on the extension model above. Each one's current seam, the rule that keeps it open and the trigger that justifies building it are in DECISIONS.md D3. Don't build one before its trigger fires.

## Data and security boundaries

- Provider credentials: never sent to the backend in plain text. The connector's credential envelope is the existing mechanism.
- Usage numbers: store `source` = `provider` or `local` with every record, and show the label in the UI. Show nothing rather than guess.
- Private threads: the existing v1.1 visibility model (`services/visibility.py`, `thread_access`) is the authority. Shared-by-default applies only to new threads, and bulk sharing is an explicit action.
