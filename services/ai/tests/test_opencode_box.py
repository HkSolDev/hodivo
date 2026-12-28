import os
import pathlib
import unittest
from unittest import mock

from services.ai.automation import ai_runners, opencode_box


class Box(unittest.TestCase):
    def test_without_the_sandbox_opencode_is_not_started(self):
        with mock.patch.dict(os.environ, {"OPENCODE_BOX": "/nowhere"}), \
                mock.patch.object(opencode_box.subprocess, "run") as started:
            with self.assertRaises(SystemExit):
                opencode_box.main("hello")
        started.assert_not_called()

    def test_home_is_hidden_and_only_official_sites_are_open(self):
        home = pathlib.Path("/home/worker")
        rules = opencode_box.settings(home, home / "box-install", home / "c" / "home", home / "c" / "t")
        self.assertIn(str(home), rules["filesystem"]["denyRead"])
        self.assertNotIn(str(home / "hodivo"), rules["filesystem"]["allowRead"])
        self.assertNotIn("*", rules["network"]["allowedDomains"])

    def test_opencode_is_tried_after_agy_and_codex_and_before_kiro(self):
        tried = []

        def fail(runner, *args):
            tried.append(runner.__name__)
            raise RuntimeError("down")

        ai_runners.BLOCKED.clear()
        with mock.patch.object(ai_runners, "run", fail), self.assertRaises(RuntimeError):
            ai_runners.invoke(ai_runners.agy, ai_runners.codex, "p", [])
        self.assertEqual(tried, ["agy", "codex", "agy_claude", "opencode", "kiro"])


if __name__ == "__main__":
    unittest.main()
