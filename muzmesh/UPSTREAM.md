# Upstream updates and attribution

This repository is a fork of [OpenAgents](https://github.com/openagents-org/openagents) (Apache-2.0, see `LICENSE`). The full upstream history is kept, so upstream authorship is preserved in every commit. Our changes live in `muzmesh/` folders plus the one-line hooks listed in `muzmesh/CUSTOMIZATIONS.md`, so upstream merges stay small.

## Branches and remotes

- Upstream line: `openagents-org/openagents` **`develop`** (this fork is based on it; tags such as `v0.8.5` are on it). `openagents-release` is a separate upstream line, far ahead of `develop`; check it with the report before ever adopting it.
- Remote names differ by checkout: in this Mac's worktree `origin` is upstream and `muzmesh` is our repository; in CI `origin` is ours. The report fetches upstream by URL, so it works in both.
- Our versions: `main` on `Muzmesh-Creative/muzmesh-workspace` is the release line. Every deployed release is a commit on `main`, recorded in `~/MuzMesh/stable/releases/<sha>`. Integration branches are `sync/upstream-<date>`.

## How an official update reaches production

1. **Detect.** `.github/workflows/upstream-sync.yml` runs daily (03:23 UTC) or on demand (Actions → Upstream sync → Run, optional branch or tag).
2. **Report.** It runs `muzmesh/scripts/upstream-report.py`, which trial-merges in memory and reports:
   - merge conflicts, flagging Muzmesh hook files;
   - hook files that upstream changed, even when they merge cleanly;
   - files changed on both sides;
   - new upstream migrations, revision clashes with ours (110 to 113) and alembic heads after the merge;
   - dependency file changes;
   - the commit list.

   Verdict: clean (exit 0), needs review (10) or conflicts (20).
3. **Integration branch.** If there are no conflicts, it creates `sync/upstream-<date>` with the merge and opens a pull request with the report. If the organization blocks Actions from opening pull requests, it opens an issue with a compare link instead. Conflicts open an issue with the report and no branch. `main` is never moved automatically.
4. **Regression tests.** The pull request runs the Muzmesh cloud `validate` job:
   - the full backend, frontend and connector suites through `test-affected.sh` against `muzmesh/test-baseline.json` (known failures tolerated, new failures fail);
   - migrations from scratch on Postgres with a single head;
   - both production images built.
5. **Resolve carefully.** Never assume a clean merge is correct. For each hook in the report, open the file and check that the Muzmesh line still sits where `CUSTOMIZATIONS.md` says. A migration clash means renumbering and re-chaining our extension migrations after upstream's head, in a separate reviewed commit, never by editing upstream's. Conflicts are resolved by hand on the integration branch (`git fetch muzmesh && git checkout sync/upstream-<date>`), keeping upstream's change and re-applying the hook.
6. **Approve.** A person merges the pull request into `main`. That deploys nothing.
7. **Production, with approval.** On the Mac:
   1. Check `git log <current release>..muzmesh/main` to see everything that would ship.
   2. With explicit approval, run `muzmesh update muzmesh/main`. It builds while the old release keeps serving, takes a local and encrypted off-site backup, migrates, swaps and restarts (about a minute).
   3. Verify `/wsapi/ready` returns 200 and that the Cloudflare Access gate still holds.
8. **Rollback.** `muzmesh rollback` returns to the previous release in seconds. Migrations are expand-only, so the old code runs on the new schema. If data itself must be restored, `muzmesh restore FILE` (or `restore-offsite`) restores the pre-update backup into a new database; it never overwrites the live one.

## By hand (no GitHub)

```sh
python3 muzmesh/scripts/upstream-report.py                     # report on upstream develop
python3 muzmesh/scripts/upstream-report.py --ref v0.9.0        # a tag
python3 muzmesh/scripts/upstream-report.py --branch sync/upstream-$(date +%Y%m%d)   # also make the branch
git checkout sync/upstream-<date> && FULL=1 workspace/scripts/test-affected.sh
```

The report never touches the working tree or the current branch. Its self-test: `python3 -m unittest muzmesh/scripts/test_upstream_report.py`.

## Other notes

- Cloud failover deploy and nightly cloud backup in `muzmesh-cloud.yml` are off until the repository variable `MUZMESH_CLOUD_DEPLOY` is `true` (see `CLOUD.md`). Production runs on the Mac.
- The separate repository `Muzmesh-Creative/muzmesh-openagents` is the desktop app patch feed and is not touched by this repository.
