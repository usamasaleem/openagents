#!/usr/bin/env python3
"""Backup retention. Reads object names on stdin, prints the names to DELETE.

    rclone lsf ... | retention.py            # policy below
    names look like  <prefix>-YYYYMMDD-HHMMSS.<ext>.age   or  <prefix>-pre-<release>-<anything>.<ext>.age

Policy (per prefix: muzmesh_stable- dumps and files- tarballs are judged separately):
  - the newest backup of each of the last 14 days
  - the newest of each of the last 8 weeks
  - the newest of each of the last 6 months
  - the 5 newest pre-update backups
Anything else is deleted. Names that don't match the pattern are never deleted.
Safety: if the policy would keep nothing, or delete everything, it deletes nothing.
"""
import re
import sys
from datetime import datetime

DAILY, WEEKLY, MONTHLY, PRE = 14, 8, 6, 5
STAMPED = re.compile(r"^(?P<prefix>[A-Za-z_]+)-(?P<ts>\d{8}-\d{6})\.[A-Za-z.]+$")
PRE_UPDATE = re.compile(r"^(?P<prefix>[A-Za-z_]+)-pre-(?P<rest>.+)$")


def _stamp(name):
    found = re.findall(r"\d{8}-\d{6}", name)
    return found[-1] if found else ""


def decide(names, now=None):
    now = now or datetime.now()
    by_prefix, pre = {}, {}
    keep, protected = set(), set()
    for n in names:
        m = STAMPED.match(n)
        if m:
            by_prefix.setdefault(m["prefix"], []).append((datetime.strptime(m["ts"], "%Y%m%d-%H%M%S"), n))
            continue
        m = PRE_UPDATE.match(n)
        if m:
            pre.setdefault(m["prefix"], []).append(n)
            continue
        protected.add(n)  # unknown names are never touched
    for items in by_prefix.values():
        items.sort(reverse=True)
        seen = {"d": set(), "w": set(), "m": set()}
        for ts, n in items:
            age_days = (now.date() - ts.date()).days
            iso = ts.isocalendar()
            for key, bucket, limit, span in (
                ("d", ts.date(), DAILY, age_days),
                ("w", (iso[0], iso[1]), WEEKLY, age_days // 7),
                ("m", (ts.year, ts.month), MONTHLY, (now.year - ts.year) * 12 + now.month - ts.month),
            ):
                if span < limit and bucket not in seen[key]:
                    seen[key].add(bucket)
                    keep.add(n)
    for items in pre.values():
        keep.update(sorted(items, key=_stamp, reverse=True)[:PRE])
    everything = {n for items in by_prefix.values() for _, n in items} | {n for items in pre.values() for n in items}
    delete = everything - keep
    if everything and not keep:
        return []  # refuse to wipe the bucket
    return sorted(delete)


if __name__ == "__main__":
    for name in decide([l.strip() for l in sys.stdin if l.strip()]):
        print(name)
