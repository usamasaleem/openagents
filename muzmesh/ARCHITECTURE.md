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

## Extension model

Built: nav items and views, settings sections, backend routes (M2); agent model fields, `modelFields` (M3). The rest of the table is still planned, and each piece gets built with its first real feature.

The plan is a few small registries at the places we customise most, instead of a plugin framework. Each upstream file gets at most a one-line hook that reads a registry. Muzmesh code lives in its own folders.

| Extension point | Upstream file that gets the one-line hook | Muzmesh registry (planned) |
|---|---|---|
| Sidebar / rail / mobile nav items + views | `layout/nav-main.tsx`, `nav-rail.tsx`, `mobile-header.tsx`, `wrapper.tsx`, `ViewMode` | `frontend/muzmesh/nav.ts` |
| Settings sections | `settings/settings-nav.tsx` (`SETTINGS_GROUPS`) + a catch-all settings route | `frontend/muzmesh/settings.ts` |
| Composer quick controls (model, effort, usage) | `chat/chat-input.tsx` | `frontend/muzmesh/composer.ts` |
| Agent model fields (built) | `agents/agent-profile-model-card.tsx`, `use-agent-model-options.ts` | registry `modelFields`, glue in `frontend/muzmesh/model-fields.tsx` |
| Dashboard widgets | new Muzmesh home view (no upstream edit) | `frontend/muzmesh/widgets.ts` |
| i18n strings | `lib/i18n/messages/*` | merged from `frontend/muzmesh/messages/*` |
| Backend routes | `app/main.py` (before `install_static_route_index`) | `backend/app/muzmesh/__init__.py` → `register(app)` |
| Backend events | the existing services where events are emitted | `backend/app/muzmesh/events.py` (simple in-process subscribers) |
| Connector runtime commands | `adapters/base.js` control handling | `packages/agent-connector/src/runtime-commands/` (already started on the WIP branch) |
| Connector usage reporting | `daemon.js` heartbeat payload | `packages/agent-connector/src/muzmesh/usage.js` |

Rules:
- Prefer an existing OpenAgents component or API before adding a registry. Add a registry only once two or more features need it.
- Every hook is listed in CUSTOMIZATIONS.md, so an upstream merge conflict points straight at it.
- Custom tables go in normal alembic migrations with a `muzmesh_` table prefix. Schema changes to upstream tables are allowed only when unavoidable, and must be nullable and backward compatible (like `reasoning_effort`).
- Permissions are always checked on the backend through the existing access services. The frontend only hides what the backend would already refuse.

## Data and security boundaries

- Provider credentials: never sent to the backend in plain text. The connector's credential envelope is the existing mechanism.
- Usage numbers: store `source` = `provider` or `local` with every record, and show the label in the UI. Show nothing rather than guess.
- Private threads: the existing v1.1 visibility model (`services/visibility.py`, `thread_access`) is the authority. Shared-by-default applies only to new threads, and bulk sharing is an explicit action.
