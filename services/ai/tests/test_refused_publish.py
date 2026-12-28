import pathlib
import subprocess
import tempfile
import unittest
from unittest import mock

from services.ai.automation import run
from services.ai.automation.publish import pending


class RefusedPublishTest(unittest.TestCase):
    def test_a_refused_record_is_kept_for_review(self):
        for summary, kept in (("succeeded=1, failed=11", ["jobs.json"]), ("succeeded=12, failed=0", [])):
            done = subprocess.CompletedProcess([], 1 if kept else 0, f"HTTP import complete: {summary}\n")
            with tempfile.TemporaryDirectory() as folder, \
                 mock.patch.object(run, "REFUSED", pathlib.Path(folder) / "refused.json"), \
                 mock.patch.object(run.subprocess, "run", return_value=done):
                self.assertTrue(run.attempt("publish", ["node", "--env-file=.env", "import.mjs", "jobs.json"]))
                self.assertEqual(pending.take(run.REFUSED), kept)


if __name__ == "__main__":
    unittest.main()
