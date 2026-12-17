# Upstream

- Upstream: `origin` = https://github.com/openagents-org/openagents, mainline `develop`. Last synced base: e1e50d0a9 (2026-12-17). Latest launcher tag: `launcher-v1.1.20`.
- Fork: `fork` = https://github.com/usamasaleem/openagents (pushes go here, never to `origin`).
- Muzmesh mainline: `muzmesh/workspace`.

## Rules that keep merges cheap

- Put new code in new files and folders (`muzmesh/`, new scripts and components). Keep edits to upstream files small and list each in CUSTOMIZATIONS.md.
- Never rewrite upstream alembic migrations. Custom migrations keep upstream's numbering. If upstream later takes the same number, renumber ours in the integration branch before merging.
- Commits on branches meant for upstream PRs must not contain `Co-Authored-By:` lines (upstream CI rejects them).

## Taking an upstream update (manual until Phase 9)

1. `git fetch origin && git log --oneline muzmesh/workspace..origin/develop` to see what is new.
2. `git switch -c integrate/<date> muzmesh/workspace && git merge origin/develop`.
3. Resolve conflicts using CUSTOMIZATIONS.md. Check `alembic heads` shows exactly one head.
4. `FULL=1 workspace/scripts/test-affected.sh`. Compare with the known failures in BENCHMARKS.md.
5. Merge into `muzmesh/workspace` only after review. Deploy only with approval.

## Trial merges

| Date | Upstream ref | Size | Conflicts | Result |
|---|---|---|---|---|
| 2026-12-17 | `origin/openagents-release` 396393aa1 (`develop` had not moved past e1e50d0a9) | 406 commits, 339 files | 2: `backend/app/models.py` (keep upstream's new class, then our last-line import), `settings/admin-context.tsx` (keep our extension line, take upstream's section list) | One alembic head (110). Typecheck clean. Backend with `--dist loadfile`: 23 failed vs 24 on pure upstream, no Jam failures. Frontend: only `lib/workspace-loading.test.ts` added, which fails on pure upstream too. Connector: 3,791 pass, the known `signin-readiness` failure. Throwaway branch deleted; nothing merged. |

Lessons:
- Conflicts land on the hook lines, as designed. Resolve by keeping upstream's change and re-adding the Muzmesh line.
- We don't take `openagents-release` itself: it is `develop` plus the openagents.org hosted layer. Merge `develop` only.
- Run the backend with `--dist loadfile`. Upstream's Jam tests rely on a session secret another test in the same worker sets, and a per-test split makes 43 of them fail spuriously.
