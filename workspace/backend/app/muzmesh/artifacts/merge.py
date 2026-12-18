# -*- coding: utf-8 -*-
"""Line-based three-way merge (no dependencies).

Both sides' changes against a common base apply when they touch different
lines. The same change on both sides counts once. Changes to the same lines,
or two insertions at the same place, are a conflict: nothing is merged.
"""
import difflib
from dataclasses import dataclass


@dataclass
class Merge:
    text: str | None  # None when the changes overlap
    conflicts: int


def _hunks(base: list[str], other: list[str]):
    sm = difflib.SequenceMatcher(None, base, other, autojunk=False)
    return [(i1, i2, other[j1:j2]) for tag, i1, i2, j1, j2 in sm.get_opcodes() if tag != "equal"]


def _overlap(a, b) -> bool:
    (a1, a2, _), (b1, b2, _) = a, b
    if a1 == a2 and b1 == b2:
        return a1 == b1  # two insertions at one spot: order is unknowable
    if a1 == a2:
        return b1 < a1 < b2 or a1 == b1
    if b1 == b2:
        return a1 < b1 < a2 or a1 == b1
    return a1 < b2 and b1 < a2


def merge3(base: str, ours: str, theirs: str) -> Merge:
    if ours == theirs or theirs == base:
        return Merge(ours, 0)
    if ours == base:
        return Merge(theirs, 0)
    b = base.splitlines(keepends=True)
    mine, other = _hunks(b, ours.splitlines(keepends=True)), _hunks(b, theirs.splitlines(keepends=True))
    conflicts = 0
    kept = list(mine)
    for h in other:
        clash = [m for m in mine if _overlap(m, h)]
        if not clash:
            kept.append(h)
        elif not (len(clash) == 1 and clash[0] == h):
            conflicts += 1
    if conflicts:
        return Merge(None, conflicts)
    out, pos = [], 0
    for i1, i2, lines in sorted(kept, key=lambda h: (h[0], h[1])):
        out.extend(b[pos:i1])
        out.extend(lines)
        pos = max(pos, i2)
    out.extend(b[pos:])
    return Merge("".join(out), 0)


def unified(before: str, after: str, label_before: str, label_after: str, limit: int = 20_000) -> str:
    diff = "".join(difflib.unified_diff(before.splitlines(keepends=True), after.splitlines(keepends=True), label_before, label_after))
    return diff if len(diff) <= limit else diff[:limit] + "\n… (diff cut short)\n"
