# Development

## Start

```sh
workspace/scripts/dev.sh            # backend :8000 (SQLite, --reload) + frontend :3001 (Turbopack)
workspace/scripts/dev.sh backend    # or: frontend
```

- Needs `uv` and Node 22. No Docker or Postgres. SQLite lives in `workspace/backend/.dev.db` (gitignored). Use Postgres with `DATABASE_URL=postgresql://...`.
- Installs run only when `requirements*.txt` or `package-lock.json` change (stamp files in `.venv/` and `node_modules/`).
- Open **http://127.0.0.1:3001**, not `localhost`. `localhost` counts as an OpenAgents host and shows the hosted sign-in, not the workspace-token form.
- Stop with **Ctrl-C** (or `kill -TERM` on the script). The script passes SIGINT to Next so the Turbopack cache is saved. `kill -9` loses it, and the next start compiles from cold (about 7.8s instead of about 1.3s).
- `make dev` (Docker) still works and is unchanged, except the backend image now installs deps with uv and a BuildKit cache.

Backup retention logic: `cd muzmesh/ops && python3 -m unittest test_retention`.

## Run the stable environment

`muzmesh start`, `muzmesh update`, `muzmesh status`: see DEPLOYMENT.md. Dev (above) and stable use different ports and databases and can run together.

## Test

```sh
workspace/scripts/test-affected.sh          # only what changed since origin/develop
workspace/scripts/test-affected.sh HEAD~1   # since any ref
FULL=1 workspace/scripts/test-affected.sh   # everything, backend in parallel
UPDATE_BASELINE=1 FULL=1 workspace/scripts/test-affected.sh   # re-record known failures
RAW=1 workspace/scripts/test-affected.sh    # plain pass/fail, no baseline
```

Frontend uses `vitest related` on the import graph. Backend runs changed tests plus `tests/test_*<module>*.py` for changed `app/` modules. Shared modules (models, database, main, config, alembic, conftest, requirements) run the full suite with `-n auto`. The agent connector runs only the test files that reach a changed file through `require` (`muzmesh/scripts/affected-node-tests.js`). It runs the whole package when a change can't be traced.

**Exit status means "new failures".** Each suite's JUnit output is compared with `muzmesh/test-baseline.json` (DECISIONS.md D1). The script prints `NEW FAILURE` lines and exits 1 only for those. It also prints tests that started passing. Update the baseline only from a full run you have checked, and commit it with the change that explains it. Put an order-dependent test in `flaky` by hand.

## Add a feature as an extension

The full list of extension points is in ARCHITECTURE.md. Normally you don't edit any upstream file.

Frontend (`workspace/frontend/muzmesh/<feature>/`):
1. `extension.ts` exports a `MuzmeshExtension`. It can declare:
   - `views`: a page with nav entries, at mode `ext:<id>`
   - `settings`: a section at `/<ws>/settings/<slug>`, with `access: 'member' | 'admin'`
   - `slots`: widgets in the composer, rail footer, agent usage or agent directory
   - `modelFields`: fields under the model picker
2. Add it to `EXTENSIONS` in `muzmesh/extensions.ts`.
3. Strings: add a namespace to `muzmesh/messages/en-US.ts` and `zh-CN.ts`, then use `t('<namespace>.key')`. Small extensions can use inline `{ 'en-US', 'zh-CN' }` labels instead.
4. API: write an `api.ts` that calls `workspaceApi.extensionRequest<T>(path, init)`.
5. To open your view from a widget, call `openExtensionView('<id>')`.

Backend (`workspace/backend/app/muzmesh/<feature>/`):
1. `router.py` with an `APIRouter`. Add `("<feature>", "app.muzmesh.<feature>.router:router")` to `ROUTERS` in `app/muzmesh/__init__.py`. Use the existing auth dependencies, because permissions are enforced on the server.
2. Tables: `models.py` with `muzmesh_<feature>_*` table names, imported from `app/muzmesh/models.py`. Then add an alembic migration with the next number and `deployment_backward_compatible = True` when it only adds tables.
3. Tests: `tests/test_muzmesh_<feature>*.py`. `test-affected.sh` picks them up for changes under `app/muzmesh/<feature>/`.

Connector (`packages/agent-connector/src/muzmesh/<feature>/`): keep the hooks in adapters and `daemon.js` to a call or two, and list them in CUSTOMIZATIONS.md.

Working examples: `about` (settings section), `reasoning-effort` (model field), `usage` (view, slots, strings, API, tables, connector).
