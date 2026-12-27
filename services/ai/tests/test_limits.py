import subprocess
import unittest
from unittest import mock

from services.ai.automation import ai_runners as r


class Limits(unittest.TestCase):
    def setUp(self):
        r.BLOCKED.clear()
        self.addCleanup(r.BLOCKED.clear)

    def test_a_limited_model_is_not_called_again_until_it_resets(self):
        called = []

        def fake(cmd, **kwargs):
            called.append(cmd[0])
            if cmd[0] == "agy":
                raise subprocess.CalledProcessError(3, cmd, "", "RESOURCE_EXHAUSTED (code 429) Resets in 19m4s.")
            return subprocess.CompletedProcess(cmd, 0, '{"ok": 1}', "")

        with mock.patch.object(r.subprocess, "run", fake), mock.patch.object(r.time, "monotonic", return_value=0):
            r.invoke(r.agy, r.codex, "a", [])
            r.invoke(r.agy, r.codex, "b", [])
        self.assertEqual(called, ["agy", "codex", "codex"])
        self.assertEqual(r.BLOCKED["agy"], 19 * 60 + 4)
        self.assertFalse(r.blocked("agy_claude"))

    def test_an_ordinary_failure_blocks_nothing(self):
        r.note_limit("agy", "Timed out")
        self.assertFalse(r.blocked("agy"))

    def test_both_codex_levels_share_one_limit(self):
        r.note_limit("codex_medium", "You have hit your usage limit")
        self.assertTrue(r.blocked("codex"))


if __name__ == "__main__":
    unittest.main()
