"""Offline tests for extras searches and reporting."""

import json
import unittest
from unittest.mock import patch

from services.ai.automation.extras.papers import links
from services.ai.automation.extras import run


PAPER = {"title": "Clerk exam", "year": 2024, "questionPaperUrl": "https://example.test/paper.pdf"}
BOOK = {"title": "Clerk exam guide", "url": "https://amazon.in/title/dp/B012345678"}


def job():
    return {"posts": [{"postName": "Clerk", "examKey": "clerk",
                       "reviewedDetails": {"employment_type": "Contract"}}]}


class PaperLinkTests(unittest.TestCase):
    def test_only_a_government_copy_is_filed_as_official(self):
        url = "https://uppsc.up.nic.in/paper.pdf"
        self.assertEqual(links(url), (url, url))
        url = "https://cdn.prepp.in/paper.pdf"
        self.assertEqual(links(url), (url, None))


def answers(*searches, key="papers", check=None):
    """Stands in for both runners: searches answer in order; a check confirms what it was given."""
    queue = list(searches)
    listed = []

    def reply(primary, fallback, prompt, failures):
        if "\nResults: " in prompt:
            if isinstance(check, Exception):
                raise check
            return check.pop(0) if check else {key: json.loads(prompt.split("\nResults: ")[1])}, "agy"
        if "\nLinks: " in prompt:
            return listed.pop(0), "agy"
        found = queue.pop(0)
        if key == "papers" and not isinstance(found, Exception):
            listed.append(found)
            found = {"pages": ["https://a.in/list"]}
        if isinstance(found, Exception):
            raise found
        return found, "agy"

    return reply


@patch("services.ai.automation.extras.search.invoke")
class ResourceSearchTests(unittest.TestCase):
    def setUp(self):
        patcher = patch("services.ai.automation.extras.search.pdf_links",
                        return_value=[{"url": PAPER["questionPaperUrl"]}])
        patcher.start()
        self.addCleanup(patcher.stop)

    def process(self, step):
        return run.process(7, job(), "2026-12-27", [step])

    @patch("services.ai.automation.extras.papers.pdf", return_value=True)
    def test_a_found_paper_is_confirmed_and_not_searched_again(self, pdf, runner):
        runner.side_effect = answers({"papers": [PAPER]})
        papers, _, failures, _, _, outcomes = self.process("PAPERS")
        self.assertEqual(papers[0]["examKey"], "clerk")
        self.assertEqual(outcomes, [{"bundle": 7, "step": "PAPERS", "outcome": "found"}])
        self.assertEqual(runner.call_count, 3)  # pages, choice, confirmation
        self.assertEqual(failures, [])
        # Codex finds the pages, AGY chooses, Codex checks.
        self.assertEqual([c.args[0].__name__ for c in runner.call_args_list], ["codex", "agy", "codex_medium"])

    @patch("services.ai.automation.extras.papers.pdf", side_effect=[False, True])
    def test_a_rejected_paper_gets_one_more_search_on_other_sites(self, pdf, runner):
        runner.side_effect = answers({"papers": [PAPER]}, {"papers": [PAPER]})
        papers, _, _, dropped, _, _ = self.process("PAPERS")
        self.assertEqual((len(papers), len(dropped)), (1, 1))
        self.assertIn("second search", runner.call_args_list[3].args[2])

    def test_no_more_than_two_searches(self, runner):
        empty = {"papers": []}
        for searches, expected in [
            ((empty, empty), "none_after_two_searches"),
            ((empty, RuntimeError("timeout")), "search_failed"),
        ]:
            with self.subTest(expected=expected):
                runner.reset_mock(side_effect=True)
                runner.side_effect = answers(*searches)
                _, _, _, _, _, outcomes = self.process("PAPERS")
                self.assertEqual(outcomes[0]["outcome"], expected)
                self.assertEqual(runner.call_count, 4 if expected == "none_after_two_searches" else 3)

    def test_a_failed_confirmation_publishes_nothing(self, runner):
        runner.side_effect = answers({"resources": [BOOK]}, {"resources": []}, key="resources",
                                     check=RuntimeError("review timed out"))
        _, study, failures, _, _, outcomes = self.process("STUDY")
        self.assertEqual(study, [])
        self.assertEqual(outcomes[0]["outcome"], "search_failed")
        self.assertIn("verification", failures[0]["runnerFailures"][0])

    @patch("services.ai.automation.extras.run.TIME_LIMIT", -1)
    def test_a_job_over_its_time_limit_is_skipped(self, runner):
        _, _, failures, _, _, _ = self.process("PAPERS")
        self.assertEqual(failures[0]["error"], "time limit reached")
        runner.assert_not_called()


if __name__ == "__main__":
    unittest.main()
