# Benchmarks

Measured on 2026-12-17 on the main dev Mac (Apple Silicon, macOS 27, Node 22.22, Python 3.12 via uv, Next 16.1.1 with Turbopack). Docker is not installed on this Mac, so the Docker numbers were not measured. Wall-clock seconds from single runs; expect ±10%.

## Phase 1: before and after

| Step | Before | After | How |
|---|---|---|---|
| Single-command start (warm) | `make dev` needs Docker; the frontend container runs `npm ci` + `next build` + `next start` (production, no HMR) | **1.2-1.6s** to both servers ready | `workspace/scripts/dev.sh` |
| Workspace route, first compile after a restart | 7.5-7.8s | **1.3-1.5s** | Graceful SIGINT stop so Turbopack writes `.next/dev/cache` (plain `kill` skips the write) |
| Backend deps, cold (no cache) | 67.7s (`pip --no-cache-dir`, as in Dockerfile) | **16.2s** (uv, no cache) | uv |
| Backend deps, warm | 67.7s every Docker rebuild | **1.4s** (uv cache); **0s** when unchanged (stamp) | uv + lockfile stamp |
| Frontend deps, unchanged lockfile | 10.5s `npm ci` (Docker always) | **0s** | lockfile stamp |
| Backend full test suite | 137s serial | **28-35s** | pytest-xdist `-n auto` (same failure set, see below) |
| Small frontend + backend change | full suites: 32s vitest + 137s pytest | **vitest related: 3 files, 18 tests**, backend targeted | `workspace/scripts/test-affected.sh` |

## Unchanged baselines (already good)

| Step | Time |
|---|---|
| `next dev` ready | 1.3-2.4s |
| `/` first compile (cold) | 4.7s |
| Server recompile after editing `chat-input.tsx` | 2.2s (SSR request; browser HMR is not measured headless) |
| Backend `uvicorn --reload` restart after a file edit | 1.4s |
| Backend cold start (first, writes .pyc) | 9.0s |
| Frontend vitest full | 32s (225/230 files pass) |

## Test baseline (pre-existing failures, not caused by Phase 1)

- Backend: 26 failed, 6 errors, 2594 passed serially; 23 failed, 6 errors in parallel (3 serial-only failures are order-dependent). Groups: browser/Playwright, `test_integrations` errors, SSRF, tokenpay, route index, and `test_migration_schema` (the init SQL stamp is `015` while alembic head is `109`; the same mismatch exists on upstream `develop` at `108`).
- Frontend: 15 failed in 5 files (browser thumbnail, browser recovery, browser keyboard, browser session snapshot, chat header).

Also seen: `test_thread_fork.py::test_fork_copies_settings_agents_and_history` fails sometimes under `-n auto` and passes on its own (order-dependent). Connector: `signin-readiness.test.js` "Claude Code" fails on this Mac before and after Phase 2 (environment-dependent).

The scripts run pytest with `--dist loadfile` (since 2026-12-17): a per-test split makes upstream Jam tests fail spuriously after an upstream merge (UPSTREAM.md).

Re-run with `FULL=1 workspace/scripts/test-affected.sh` and compare before claiming a regression.
