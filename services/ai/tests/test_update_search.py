import unittest
from unittest import mock

from services.ai.automation import ai_runners
from services.ai.automation.updates import find


def answer(updates, failure=None):
    def invoke(primary, fallback, prompt, failures):
        if failure:
            failures.append(failure)
        return {"updates": updates}, "codex"

    return invoke


class UpdateSearch(unittest.TestCase):
    def search(self, invoke):
        with mock.patch.object(find, "invoke", invoke):
            return find.find("", "", "2026-12-27", [], [], ["trends: missing key"])

    def test_empty_answer_after_a_failed_runner_is_a_failure(self):
        with self.assertRaisesRegex(RuntimeError, "no JSON"):
            self.search(answer([], "agy: no JSON object in response"))

    def test_empty_answer_from_a_working_runner_passes(self):
        self.assertEqual(self.search(answer([])), [])

    def test_backup_results_are_kept(self):
        self.assertEqual(self.search(answer([{"slug": "a"}], "agy: timeout")), [{"slug": "a"}])

    def test_agy_is_told_not_to_run_commands(self):
        self.assertTrue(ai_runners.agy("ask", None)[-1].startswith(ai_runners.NO_COMMANDS))


if __name__ == "__main__":
    unittest.main()
