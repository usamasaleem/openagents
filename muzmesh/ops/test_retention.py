import unittest
from datetime import datetime, timedelta

import retention

NOW = datetime(2026, 12, 17, 12, 0, 0)


def names(days, per_day=2, prefix="muzmesh_stable"):
    out = []
    for d in range(days):
        for h in range(per_day):
            ts = (NOW - timedelta(days=d)).replace(hour=3 + 10 * h, minute=15, second=0)
            out.append(f"{prefix}-{ts:%Y%m%d-%H%M%S}.dump.age")
    return out


class Retention(unittest.TestCase):
    def test_recent_days_keep_one_per_day_and_old_thins_out(self):
        all_names = names(400)
        gone = set(retention.decide(all_names, NOW))
        kept = [n for n in all_names if n not in gone]
        self.assertLessEqual(len(kept), 14 + 8 + 6)
        self.assertGreaterEqual(len(kept), 14)
        for d in range(14):  # every one of the last 14 days has a backup
            day = (NOW - timedelta(days=d)).strftime("%Y%m%d")
            self.assertTrue(any(day in n for n in kept), day)
        newest = max(all_names)
        self.assertIn(newest, kept)

    def test_nothing_deleted_when_few(self):
        self.assertEqual(retention.decide(names(5, 1), NOW), [])

    def test_two_prefixes_are_independent(self):
        a = names(40, 1) + names(40, 1, prefix="files")
        gone = retention.decide(a, NOW)
        self.assertTrue(any(n.startswith("files-") for n in gone))
        self.assertTrue(any(n.startswith("muzmesh_stable-") for n in gone))
        self.assertTrue(any(n.startswith("files-") for n in a if n not in gone))

    def test_pre_update_keeps_five_newest(self):
        pre = [f"muzmesh_stable-pre-{h}-20261217-0000{i:02d}.dump.age" for i, h in enumerate("zyxwvutsr")]
        gone = retention.decide(pre, NOW)
        self.assertEqual(len(gone), 4)
        self.assertNotIn("muzmesh_stable-pre-r-20261217-000008.dump.age", gone)

    def test_unknown_names_are_never_deleted(self):
        self.assertEqual(retention.decide(["notes.txt", "README"] + names(2, 1), NOW), [])

    def test_empty_and_never_wipes(self):
        self.assertEqual(retention.decide([], NOW), [])


if __name__ == "__main__":
    unittest.main()
