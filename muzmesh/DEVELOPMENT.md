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

## Test

```sh
workspace/scripts/test-affected.sh          # only what changed since origin/develop
workspace/scripts/test-affected.sh HEAD~1   # since any ref
FULL=1 workspace/scripts/test-affected.sh   # everything, backend in parallel
```

Frontend uses `vitest related` on the import graph. Backend runs changed tests plus `tests/test_*<module>*.py` for changed `app/` modules. Shared modules (models, database, main, config, alembic, conftest, requirements) run the full suite with `-n auto`. The agent connector runs `npm test` when anything under it changed. Known pre-existing failures are listed in BENCHMARKS.md.
