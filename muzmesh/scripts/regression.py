#!/usr/bin/env python3
"""Compare a test run (JUnit XML) with the known-failures baseline.

    regression.py compare <suite> <junit.xml>   exit 1 only on NEW failures
    regression.py update  <suite> <junit.xml>   record this (full) run's failures

<suite> is backend, frontend or connector. The baseline lives in
muzmesh/test-baseline.json: {"failing": {suite: [ids]}, "flaky": {suite: [ids]}}.
Flaky ids (order-dependent upstream tests) are ignored either way. Every suite
already has pre-existing failures, so without this a run "fails" every time and
regressions have to be found by diffing lists by hand.
"""
import json
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

BASELINE = Path(__file__).resolve().parent.parent / "test-baseline.json"


def results(junit: str) -> tuple[set[str], set[str]]:
    """(all test ids, failing test ids) from a JUnit XML file."""
    ran, failed = set(), set()

    def walk(node, suites):
        for child in node:
            if child.tag == "testsuite":
                walk(child, suites + [child.get("name", "")])
            elif child.tag == "testcase":
                cls = child.get("classname", "")
                # node --test has no file in classname; the suite path identifies the test.
                prefix = " > ".join(s for s in suites if s) if cls in ("", "test") else cls
                tid = f"{prefix} :: {child.get('name', '')}"
                ran.add(tid)
                if child.find("failure") is not None or child.find("error") is not None:
                    failed.add(tid)

    walk(ET.parse(junit).getroot(), [])
    return ran, failed


def load() -> dict:
    if BASELINE.exists():
        return json.loads(BASELINE.read_text())
    return {"failing": {}, "flaky": {}}


def main() -> int:
    if len(sys.argv) != 4 or sys.argv[1] not in ("compare", "update"):
        print(__doc__)
        return 2
    cmd, suite, junit = sys.argv[1:]
    if not Path(junit).exists():
        print(f"regression: no results for {suite} ({junit})")
        return 1
    ran, failed = results(junit)
    base = load()
    flaky = set(base.get("flaky", {}).get(suite, []))
    if cmd == "update":
        base.setdefault("failing", {})[suite] = sorted(failed - flaky)
        BASELINE.write_text(json.dumps(base, indent=2, ensure_ascii=False) + "\n")
        print(f"regression: baseline for {suite} = {len(failed - flaky)} known failures ({len(ran)} tests)")
        return 0
    known = set(base.get("failing", {}).get(suite, []))
    new = sorted(failed - known - flaky)
    fixed = sorted((known & ran) - failed)
    print(f"regression [{suite}]: {len(ran)} ran, {len(failed)} failed, "
          f"{len(failed & known)} known, {len(new)} NEW, {len(fixed)} now passing")
    for tid in new:
        print(f"  NEW FAILURE  {tid}")
    for tid in fixed[:10]:
        print(f"  now passing  {tid}  (remove from the baseline: UPDATE_BASELINE=1 FULL=1 ...)")
    return 1 if new else 0


if __name__ == "__main__":
    sys.exit(main())
