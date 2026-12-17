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
