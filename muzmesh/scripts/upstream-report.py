#!/usr/bin/env python3
"""Compatibility report for an official OpenAgents update. Read-only by default.

    python3 muzmesh/scripts/upstream-report.py                 # upstream develop
    python3 muzmesh/scripts/upstream-report.py --ref v0.9.0    # a release tag
    python3 muzmesh/scripts/upstream-report.py --target SHA    # an already fetched commit (no network)
    python3 muzmesh/scripts/upstream-report.py --branch sync/upstream-20261218   # also make an integration branch

It never touches the working tree or the current branch: the trial merge runs
in memory (`git merge-tree --write-tree`). With --branch, a clean merge becomes
a new branch built with `git commit-tree`; `main` is never moved. Nothing is
pushed. Exit status: 0 clean, 10 needs review, 20 conflicts, 2 usage error.
"""
from __future__ import annotations

import argparse
import os
import re
import subprocess
import sys

UPSTREAM = "https://github.com/openagents-org/openagents.git"
VERSIONS = "workspace/backend/alembic/versions/"
DEPENDENCY_FILES = re.compile(r"(^|/)(package(-lock)?\.json|requirements[^/]*\.txt|[^/]*\.lock|pyproject\.toml|uv\.lock)$")


def git(*args, check=True):
    out = subprocess.run(["git", *args], capture_output=True, text=True)
    if check and out.returncode != 0:
        sys.exit(f"git {' '.join(args)} failed: {out.stderr.strip()}")
    return out


def lines(*args):
    return [line for line in git(*args).stdout.splitlines() if line]


def fetch(url: str, ref: str) -> str:
    local = f"refs/muzmesh/upstream/{ref}"
    for remote in (f"refs/heads/{ref}", f"refs/tags/{ref}"):
        if git("fetch", "--quiet", "--no-tags", url, f"+{remote}:{local}", check=False).returncode == 0:
            return git("rev-parse", local).stdout.strip()
    sys.exit(f"could not fetch {ref} from {url}")


def hooked_files(root: str) -> set[str]:
    """Upstream files Muzmesh edits, from the table in muzmesh/CUSTOMIZATIONS.md.
    A cell may list several files; a bare name is in the folder of the one before it."""
    text = open(os.path.join(root, "muzmesh/CUSTOMIZATIONS.md"), encoding="utf-8").read()
    found = set()
    for cell in re.findall(r"^\|([^|]*`[^|]*)\|", text, re.M):
        folder = ""
        for path in re.findall(r"`([^`]+)`", cell):
            path = path.split(" ")[0]
            if "/" in path:
                folder = os.path.dirname(path)
            elif folder:
                path = f"{folder}/{path}"
            brace = re.search(r"\{([^}]*)\}", path)
            options = [path[:brace.start()] + o + path[brace.end():] for o in brace.group(1).split(",")] if brace else [path]
            for option in options:
                for full in (option, f"workspace/{option}"):
                    if os.path.isfile(os.path.join(root, full)):
                        found.add(full)
    return found


def migrations(commit: str) -> dict[str, tuple[str, str | None]]:
    """filename -> (revision, down_revision) for every alembic version at a commit."""
    out = {}
    for path in lines("ls-tree", "--name-only", commit, VERSIONS):
        if not path.endswith(".py"):
            continue
        body = git("show", f"{commit}:{path}").stdout
        rev = re.search(r"^revision\s*(?::[^=]*)?=\s*['\"]([^'\"]+)['\"]", body, re.M)
        down = re.search(r"^down_revision\s*(?::[^=]*)?=\s*(?:['\"]([^'\"]+)['\"]|None)", body, re.M)
        if rev:
            out[os.path.basename(path)] = (rev.group(1), down.group(1) if down else None)
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--ref", default="develop", help="upstream branch or tag (default develop)")
    ap.add_argument("--url", default=UPSTREAM)
    ap.add_argument("--target", help="commit to compare against instead of fetching")
    ap.add_argument("--head", default="HEAD", help="our side (default HEAD)")
    ap.add_argument("--branch", help="create this integration branch when the merge is clean")
    ap.add_argument("--out", help="also write the report to this file")
    a = ap.parse_args()

    root = git("rev-parse", "--show-toplevel").stdout.strip()
    os.chdir(root)
    head = git("rev-parse", a.head).stdout.strip()
    target = git("rev-parse", a.target).stdout.strip() if a.target else fetch(a.url, a.ref)
    label = a.target or a.ref
    base = git("merge-base", head, target).stdout.strip()
    behind = int(git("rev-list", "--count", f"{head}..{target}").stdout)
    ahead = int(git("rev-list", "--count", f"{target}..{head}").stdout)

    upstream_changed = set(lines("diff", "--name-only", base, target))
    ours_changed = set(lines("diff", "--name-only", base, head))
    hooks = hooked_files(root)

    merge = git("merge-tree", "--write-tree", "--name-only", "--no-messages", head, target, check=False)
    if merge.returncode not in (0, 1):
        sys.exit(f"trial merge failed: {merge.stderr.strip()}")
    out_lines = merge.stdout.splitlines()
    tree = out_lines[0] if out_lines else ""
    conflicts = sorted({line for line in out_lines[1:] if line}) if merge.returncode == 1 else []

    # Migrations: new upstream versions, revision ids used by both sides, heads after the merge.
    ours_m, theirs_m, base_m = migrations(head), migrations(target), migrations(base)
    new_upstream = {f: v for f, v in theirs_m.items() if f not in base_m}
    new_ours = {f: v for f, v in ours_m.items() if f not in base_m}
    merged = {**ours_m, **theirs_m}
    revs = [rev for rev, _ in merged.values()]
    clashes = sorted({rev for rev in revs if revs.count(rev) > 1}
                     | ({r for r, _ in new_upstream.values()} & {r for r, _ in new_ours.values()}))
    downs = {down for _, down in merged.values()}
    heads = sorted({rev for rev, _ in merged.values() if rev not in downs})

    hooked_touched = sorted(hooks & upstream_changed)
    both_touched = sorted((upstream_changed & ours_changed) - set(conflicts))
    deps = sorted(f for f in upstream_changed if DEPENDENCY_FILES.search(f))
    commits = lines("log", "--no-merges", "--format=- %h %s", f"{head}..{target}")

    if conflicts or clashes:
        verdict, code = "conflicts", 20
    elif behind == 0:
        verdict, code = "up to date", 0
    elif hooked_touched or both_touched or new_upstream or deps or len(heads) > 1:
        verdict, code = "needs review", 10
    else:
        verdict, code = "clean", 0

    r = [f"# Upstream compatibility report: {label}", "",
         f"- Ours: `{head[:10]}`  Upstream: `{target[:10]}`  Merge base: `{base[:10]}`",
         f"- Upstream is {behind} commits ahead of us; we are {ahead} commits ahead of it.",
         f"- **Verdict: {verdict}**", ""]

    def section(title, items, empty="None."):
        r.append(f"## {title}")
        r.extend(items if items else [empty])
        r.append("")

    section("Merge conflicts (trial merge, nothing written)", [f"- `{f}`{' (Muzmesh hook)' if f in hooks else ''}" for f in conflicts])
    section("Migration clashes", [f"- revision `{rev}` exists on both sides: renumber ours after upstream's head" for rev in clashes])
    section("New upstream migrations", [f"- `{f}`: revision `{rev}`, after `{down}`" for f, (rev, down) in sorted(new_upstream.items())])
    section("Alembic heads after the merge", [f"- `{h}`" for h in heads]
            + (["", "More than one head: re-chain our extension migrations onto upstream's head before deploying."] if len(heads) > 1 else []))
    section("Hooked upstream files changed upstream (check each Muzmesh hook still applies)", [f"- `{f}`" for f in hooked_touched])
    section("Files changed on both sides that merged cleanly (review the result)", [f"- `{f}`" for f in both_touched[:50]]
            + ([f"- ... and {len(both_touched) - 50} more"] if len(both_touched) > 50 else []))
    section("Dependency changes upstream (reinstall and rebuild)", [f"- `{f}`" for f in deps])
    section(f"Upstream commits ({len(commits)} without merges)", commits[:60] + ([f"- ... and {len(commits) - 60} more"] if len(commits) > 60 else []))

    if a.branch:
        if code == 20 or behind == 0:
            r.append(f"No integration branch: {'the merge has conflicts' if code == 20 else 'nothing to merge'}.")
        elif git("rev-parse", "--verify", "--quiet", f"refs/heads/{a.branch}", check=False).returncode == 0:
            r.append(f"No integration branch: `{a.branch}` already exists.")
        else:
            msg = f"Merge upstream OpenAgents {label} ({target[:10]})\n\nVerdict: {verdict}. See muzmesh/UPSTREAM.md."
            commit = git("commit-tree", tree, "-p", head, "-p", target, "-m", msg).stdout.strip()
            git("branch", a.branch, commit)
            r.append(f"Integration branch `{a.branch}` created at `{commit[:10]}` (not pushed, `main` untouched).")
        r.append("")

    report = "\n".join(r).rstrip() + "\n"
    print(report)
    if a.out:
        with open(a.out, "w", encoding="utf-8") as fh:
            fh.write(report)
    return code


if __name__ == "__main__":
    sys.exit(main())
