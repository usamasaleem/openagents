"""Self-test for upstream-report.py in a throwaway repository.

    python3 -m unittest muzmesh/scripts/test_upstream_report.py
"""
import os
import subprocess
import sys
import tempfile
import unittest

SCRIPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "upstream-report.py")
MIG = "workspace/backend/alembic/versions/"


class UpstreamReport(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.root = self.dir.name
        self.git("init", "-q", "-b", "main")
        self.git("config", "user.email", "t@example.test")
        self.git("config", "user.name", "t")
        self.write("muzmesh/CUSTOMIZATIONS.md", "| `backend/app/main.py` | hook |\n")
        self.write("workspace/backend/app/main.py", "app = 1\n")
        self.write("README.md", "base\n")
        self.migration("109_base.py", "109", "108")
        self.commit("base")
        self.git("branch", "upstream")

    def tearDown(self):
        self.dir.cleanup()

    def git(self, *args):
        return subprocess.run(["git", *args], cwd=self.root, check=True, capture_output=True, text=True).stdout

    def write(self, path, text):
        full = os.path.join(self.root, path)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "w") as fh:
            fh.write(text)

    def migration(self, name, rev, down):
        self.write(MIG + name, f'revision = "{rev}"\ndown_revision = "{down}"\n')

    def commit(self, msg):
        self.git("add", "-A")
        self.git("commit", "-q", "-m", msg)

    def on(self, branch, fn, msg):
        self.git("checkout", "-q", branch)
        fn()
        self.commit(msg)
        self.git("checkout", "-q", "main")

    def run_report(self, *extra):
        out = subprocess.run([sys.executable, SCRIPT, "--target", "upstream", *extra],
                             cwd=self.root, capture_output=True, text=True)
        return out.returncode, out.stdout

    def test_clean_update(self):
        self.on("upstream", lambda: self.write("docs.md", "new\n"), "docs")
        code, out = self.run_report("--branch", "sync/test")
        self.assertEqual(code, 0, out)
        self.assertIn("Verdict: clean", out)
        self.assertIn("sync/test", self.git("branch"))
        self.assertEqual(self.git("rev-parse", "HEAD"), self.git("rev-parse", "main"))  # main untouched
        self.assertEqual(self.git("status", "--porcelain"), "")

    def test_hook_change_needs_review(self):
        self.on("upstream", lambda: self.write("workspace/backend/app/main.py", "app = 2\n"), "upstream main")
        code, out = self.run_report()
        self.assertEqual(code, 10, out)
        self.assertIn("`workspace/backend/app/main.py`", out.split("Hooked upstream files")[1])

    def test_conflict_and_migration_clash(self):
        self.on("upstream", lambda: (self.write("README.md", "theirs\n"), self.migration("110_up.py", "110", "109")), "up")
        self.write("README.md", "ours\n")
        self.migration("110_muzmesh.py", "110", "109")
        self.commit("ours")
        code, out = self.run_report("--branch", "sync/bad")
        self.assertEqual(code, 20, out)
        self.assertIn("`README.md`", out)
        self.assertIn("revision `110` exists on both sides", out)
        self.assertNotIn("sync/bad", self.git("branch"))

    def test_two_heads_need_review(self):
        self.on("upstream", lambda: self.migration("110_up.py", "110", "109"), "up")
        self.migration("200_muzmesh.py", "200", "109")
        self.commit("ours")
        code, out = self.run_report()
        self.assertEqual(code, 10, out)
        self.assertIn("More than one head", out)


if __name__ == "__main__":
    unittest.main()
