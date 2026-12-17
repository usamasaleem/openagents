# Upstream and attribution

This repository is a fork of [OpenAgents](https://github.com/openagents-org/openagents) (Apache-2.0, see `LICENSE`). The full upstream history is kept, so upstream authorship is preserved in every commit. Our changes live in `muzmesh/` folders plus the one-line hooks listed in `muzmesh/CUSTOMIZATIONS.md`, so upstream merges stay small.

- **Git remotes:** `upstream` is `openagents-org/openagents` (fetch only). `origin` is this repository.
- **Sync:** `.github/workflows/upstream-sync.yml` runs daily. If upstream `develop` has new commits it opens a `sync/upstream-<date>` pull request; the normal validation runs on it and a person merges. A conflict opens an issue instead. Nothing reaches `main` without a pull request.
- **By hand:** `git fetch upstream develop && git merge upstream/develop`, then `FULL=1 workspace/scripts/test-affected.sh`.
- **Branches:** `main` is production (a merge deploys). Work on `feature/...`, `fix/...` or `chore/...` branches and open a pull request. Local development needs no cloud account.
- The separate repository `Muzmesh-Creative/muzmesh-openagents` is the desktop app patch feed and is not touched by this repository.
