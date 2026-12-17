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

## Dev loop, 2026-12-17 (long-term acceleration pass)

| Step | Time | Note |
|---|---|---|
| `tsc --noEmit` cold / incremental | 16.9s / 2.1s | already `"incremental": true` |
| vitest, one file / `related muzmesh/registry.ts` (50 files) / full | 0.9s / 13.0s / 31s | the registry is imported by the layout, so it touches many files |
| Backend full suite (`-n auto --dist loadfile`) | 29.4s | |
| Connector full suite | 39.5s → selected **26-32s** | D2: 29-71 of 192 test files for typical changes (`daemon.js` 29 files 25.9s, `usage/collectors.js` 30 files 27.6s, `adapters/opencode.js` 65 files 31.5s) |
| `FULL=1 test-affected.sh` (all three suites + gate) | 104s | |
| Regression gate / connector selector overhead | 0.05s / 0.13s | |
| Finding a regression in a run | manual diff of ~40 known failures → **automatic** | D1: exits 1 only on new failures |

## Stable environment (Phase 3)

| Step | Time |
|---|---|
| First install: Postgres init, migrations 001-110 on a fresh database | under 2s for migrations |
| `muzmesh update` build of a new release (uv + npm ci + next build, warm caches) | 49s total, old release keeps serving |
| Swap interruption (symlink flip + restart + health) | about 2.6s; `rollback` 2s |
| Crash recovery (`kill -9` of each service) | restarted in about 1s |
| Backup of a fresh database | 232 KB, under 1s |

**Largest remaining bottleneck: connector wall clock.** Two upstream tests wait on real timers: `kimi.test.js` "KimiAdapter idle watchdog" (27s) and `opencode-create-model.test.js` (21s, spawns `agn create`). Any change that selects either one costs at least that long. The fix is fake timers in those upstream tests. Send it upstream rather than diverging (UPSTREAM.md). Next after that is the frontend registry hub (13s `related` runs).

## Test baseline (pre-existing failures, not caused by Phase 1)

The machine-readable list is `muzmesh/test-baseline.json` (D1). The notes below explain it.

- Backend: 26 failed, 6 errors, 2594 passed serially; 23 failed, 6 errors in parallel (3 serial-only failures are order-dependent). Groups: browser/Playwright, `test_integrations` errors, SSRF, tokenpay, route index, and `test_migration_schema` (the init SQL stamp is `015` while alembic head is `109`; the same mismatch exists on upstream `develop` at `108`).
- Frontend: 15 failed in 5 files (browser thumbnail, browser recovery, browser keyboard, browser session snapshot, chat header).

Also seen: `test_thread_fork.py::test_fork_copies_settings_agents_and_history` fails sometimes under `-n auto` and passes on its own (order-dependent). Connector: `signin-readiness.test.js` "Claude Code" fails on this Mac before and after Phase 2 (environment-dependent).

The scripts run pytest with `--dist loadfile` (since 2026-12-17): a per-test split makes upstream Jam tests fail spuriously after an upstream merge (UPSTREAM.md).

`test-affected.sh` compares every run with `muzmesh/test-baseline.json` automatically. The baseline has 15 frontend, 23 backend and 1 connector known failures. `test_external_agents::test_direct_message_round_trip` and `test_thread_collaboration::test_owner_can_save_but_other_participant_cannot` pass and fail between full runs, so they are listed as flaky.
