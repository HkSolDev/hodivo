import unittest
from unittest import mock

from services.ai.automation import ai_runners
from services.ai.automation.updates import check, dedupe, find


def answer(updates, failure=None):
    def invoke(primary, fallback, prompt, failures):
        if failure:
            failures.append(failure)
        return {"updates": updates}, "codex"

    return invoke


class UpdateSearch(unittest.TestCase):
    def search(self, invoke):
        with mock.patch.object(find, "invoke", invoke):
            return find.find("", "", "2026-12-27", [], [], ["trends: missing key"], "")

    def test_empty_answer_after_a_failed_runner_is_a_failure(self):
        with self.assertRaisesRegex(RuntimeError, "no JSON"):
            self.search(answer([], "agy: no JSON object in response"))

    def test_empty_answer_from_a_working_runner_passes(self):
        self.assertEqual(self.search(answer([])), [])

    def test_backup_results_are_kept(self):
        self.assertEqual(self.search(answer([{"slug": "a"}], "agy: timeout")), [{"slug": "a"}])

    def test_each_trend_is_searched_and_duplicates_are_dropped(self):
        asked = []

        def invoke(primary, fallback, prompt, failures):
            asked.append(prompt)
            return {"updates": [{"slug": "a"}]}, "agy"

        trends = [{"query": "one", "search_volume": 2}, {"query": "two", "search_volume": 1}]
        with mock.patch.object(find, "invoke", invoke):
            found = find.find("", "ALL", "2026-12-27", trends, [], [], "ONE")
        self.assertEqual(len(asked), 3)
        self.assertEqual(found, [{"slug": "a"}])

    def test_home_page_is_not_a_notice(self):
        self.assertFalse(check.official_link({"officialNoticeUrl": "https://pscuk.net.in/"}))
        self.assertTrue(check.official_link({"officialNoticeUrl": "https://dsssb.delhi.gov.in/802-23.pdf"}))

    def test_checker_cannot_drop_identity_or_confirm_another_batch(self):
        def invoke(primary, fallback, prompt, failures):
            rows = [{"slug": "s0", "officialPublishedAt": "2026-12-27", "officialNoticeUrl": "https://a.gov.in/n.pdf"}]
            return {"confirmed": ["s0"], "updates": rows}, "codex"

        updates = [{"slug": f"s{n}", "scope": "RECRUITMENT_WIDE"} for n in range(check.BATCH + 1)]
        with mock.patch.object(check, "invoke", invoke), mock.patch.object(check, "fetch", return_value=("u", b"ok")):
            kept, _ = check.check(updates, "", "2026-12-27", [])
        self.assertEqual([(u["slug"], u["scope"]) for u in kept], [("s0", "RECRUITMENT_WIDE")])

    def test_only_a_link_that_is_clearly_dead_is_held_back(self):
        def answered(status):
            def fetch(url, *, statuses, **_):
                statuses.append(status)

            return fetch

        for path, status, held in (("n.pdf", 404, True), ("Result/", 403, True), ("n.pdf", 403, False), ("Result/", 503, False)):
            with mock.patch.object(check, "fetch", answered(status)):
                self.assertEqual(check.dead({"officialNoticeUrl": "https://a.gov.in/" + path}), held, (path, status))

    def test_a_published_notice_link_is_not_added_again(self):
        row = {"officialNoticeUrl": "https://x.gov.in/a", "kind": "RESULT", "officialPublishedAt": "2026-12-25"}
        self.assertEqual(dedupe.new_only([{**row, "slug": "b"}], [row]), [])

    def test_agy_is_told_not_to_run_commands(self):
        self.assertTrue(ai_runners.agy("ask", None)[-1].startswith(ai_runners.NO_COMMANDS))


if __name__ == "__main__":
    unittest.main()
