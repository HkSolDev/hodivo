"""Offline tests for extras searches and reporting."""

import contextlib
import functools
import io
import json
import os
import pathlib
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch
from urllib.error import HTTPError

from services.ai.automation.extras.papers import links
from services.ai.automation.extras import run, videos


PAPER = {"title": "Clerk exam", "year": 2024, "questionPaperUrl": "https://example.test/paper.pdf"}
BOOK = {"title": "Clerk exam guide", "url": "https://amazon.in/title/dp/B012345678"}
VIDEO_QUERIES = {"queries": [{"q": "clerk syllabus complete lecture"}]}


def job():
    return {"posts": [{"postName": "Clerk", "examKey": "clerk",
                       "reviewedDetails": {"employment_type": "Contract"}}]}


def youtube_error(code):
    return HTTPError("https://example.test", code, "API error", {}, None)


class PaperLinkTests(unittest.TestCase):
    def test_only_a_government_copy_is_filed_as_official(self):
        url = "https://uppsc.up.nic.in/paper.pdf"
        self.assertEqual(links(url), (url, url))
        url = "https://cdn.prepp.in/paper.pdf"
        self.assertEqual(links(url), (url, None))


def confirm_all(runner, other, prompt, failures):
    """Stands in for the second model, which would otherwise be a real AI call."""
    return {"papers": json.loads(prompt.split("\nResults: ")[1])}, "codex"


class ResourceSearchTests(unittest.TestCase):
    def setUp(self):
        verifier = patch("services.ai.automation.extras.search.invoke", side_effect=confirm_all)
        verifier.start()
        self.addCleanup(verifier.stop)

    def process(self, step):
        return run.process(7, job(), "2026-12-27", [step])

    @patch("services.ai.automation.extras.papers.pdf", return_value=True)
    @patch("services.ai.automation.extras.search.run", return_value={"papers": [PAPER]})
    def test_contract_post_with_paper_does_not_search_twice(self, runner, pdf):
        papers, _, failures, _, _, outcomes = self.process("PAPERS")
        self.assertEqual(papers[0]["examKey"], "clerk")
        self.assertEqual(outcomes, [{"bundle": 7, "step": "PAPERS", "outcome": "found"}])
        runner.assert_called_once()
        self.assertIs(runner.call_args.args[0], run.agy)
        self.assertIn("Contract", runner.call_args.args[1])
        pdf.assert_called_once_with(PAPER["questionPaperUrl"])
        self.assertEqual(failures, [])

    @patch("services.ai.automation.extras.papers.pdf", side_effect=[False, True])
    @patch("services.ai.automation.extras.search.run", side_effect=[{"papers": [PAPER]}, {"papers": [PAPER]}])
    def test_rejected_paper_triggers_search_on_other_sites(self, runner, pdf):
        papers, _, _, dropped, _, outcomes = self.process("PAPERS")
        self.assertEqual(len(papers), 1)
        self.assertEqual(len(dropped), 1)
        self.assertEqual(pdf.call_count, 2)
        self.assertEqual(outcomes[0]["outcome"], "found")
        first, second = runner.call_args_list
        self.assertIs(first.args[0], run.agy)
        self.assertIs(second.args[0], run.codex)
        self.assertIn("public archives and candidate communities", second.args[1])

    @patch("services.ai.automation.extras.search.run")
    def test_paper_outcome_distinguishes_empty_and_failed_searches(self, runner):
        empty = {"papers": []}
        for responses, expected in [
            ([empty, empty], "none_after_two_searches"),
            ([empty, RuntimeError("timeout")], "search_failed"),
            ([RuntimeError("timeout"), empty], "search_failed"),
            ([empty, {}], "search_failed"),
        ]:
            with self.subTest(responses=responses):
                runner.reset_mock(side_effect=True)
                runner.side_effect = responses
                _, _, failures, _, _, outcomes = self.process("PAPERS")
                self.assertEqual(outcomes[0]["outcome"], expected)
                self.assertEqual(runner.call_count, 2)
                self.assertEqual(bool(failures), expected == "search_failed")

    @patch("services.ai.automation.extras.study.TAG", "test-tag")
    @patch("services.ai.automation.extras.search.invoke", return_value=({"resources": [BOOK]}, "codex"))
    @patch("services.ai.automation.extras.search.run")
    def test_books_use_alternate_sources_only_after_an_empty_search(self, runner, verify):
        for responses in ([{"resources": [BOOK]}], [{"resources": []}, {"resources": [BOOK]}]):
            with self.subTest(responses=responses):
                runner.reset_mock()
                verify.reset_mock()
                runner.side_effect = responses
                _, study, failures, _, _, outcomes = self.process("STUDY")
                self.assertEqual(study[0]["url"], "https://www.amazon.in/dp/B012345678")
                self.assertEqual(study[0]["affiliateUrl"], study[0]["url"] + "?tag=test-tag")
                self.assertEqual(outcomes[0]["outcome"], "found")
                self.assertEqual(failures, [])
                self.assertEqual(runner.call_count, len(responses))
                self.assertIs(runner.call_args_list[0].args[0], run.agy)
                if len(responses) == 2:
                    self.assertIs(runner.call_args.args[0], run.codex)
                    self.assertIn("publisher catalogues", runner.call_args.args[1])
                verify.assert_called_once()
                # Confirmed by whichever model did not do the search.
                self.assertIs(verify.call_args.args[0], run.codex if len(responses) == 1 else run.agy)
                self.assertIs(verify.call_args.args[1], verify.call_args.args[0])

    @patch("services.ai.automation.extras.search.invoke", side_effect=RuntimeError("review timed out"))
    @patch("services.ai.automation.extras.search.run", side_effect=[{"resources": [BOOK]}, {"resources": []}])
    def test_book_review_failure_is_logged_separately_from_discovery(self, runner, verify):
        _, study, failures, _, _, outcomes = self.process("STUDY")
        self.assertEqual(study, [])
        self.assertEqual(outcomes[0]["outcome"], "search_failed")
        self.assertIn("verification", failures[0]["runnerFailures"][0])

    @patch("services.ai.automation.extras.study.TAG", None)
    @patch("services.ai.automation.extras.search.invoke")
    @patch("services.ai.automation.extras.search.run", return_value={"resources": [BOOK]})
    def test_book_validation_can_reject_first_search_and_keep_an_affiliate_product(self, runner, verify):
        verify.side_effect = [
            ({"resources": [{"url": "https://www.amazon.in/s?k=books"}]}, "codex"),
            ({"resources": [BOOK]}, "codex"),
        ]
        _, study, failures, dropped, _, outcomes = self.process("STUDY")
        self.assertEqual(runner.call_count, 2)
        self.assertTrue(study[0]["affiliateUrl"].startswith(study[0]["url"] + "?tag="))
        self.assertEqual(dropped[0]["reason"], "not an Amazon India product page")
        self.assertEqual(outcomes[0]["outcome"], "found")
        self.assertEqual(failures, [])


class VideoSearchTests(unittest.TestCase):
    @patch("services.ai.automation.extras.videos.urlopen")
    def test_youtube_retries_429_and_returns_the_successful_response(self, open_url):
        response = Mock()
        response.read.return_value = b'{"items": [{"id": "video"}]}'
        connection = open_url.return_value
        connection.__enter__.return_value = response
        open_url.side_effect = [youtube_error(429), youtube_error(429), connection]

        sleep = Mock()
        self.assertEqual(videos.get("videos", {}, "test-key", sleep=sleep), [{"id": "video"}])
        self.assertEqual([call.args[0] for call in sleep.call_args_list], [1, 2])
        self.assertEqual(open_url.call_count, 3)

    @patch("services.ai.automation.extras.videos.urlopen", side_effect=youtube_error(403))
    def test_other_youtube_http_errors_are_not_retried(self, open_url):
        sleep = Mock()
        with self.assertRaises(HTTPError):
            videos.get("search", {}, "test-key", sleep=sleep)
        sleep.assert_not_called()
        open_url.assert_called_once()

    @patch.dict(os.environ, {"YOUTUBE_API_KEY": "test-key"})
    @patch("services.ai.automation.extras.run.invoke", return_value=(VIDEO_QUERIES, "agy"))
    @patch("services.ai.automation.extras.videos.urlopen", side_effect=youtube_error(429))
    def test_video_retry_exhaustion_updates_log_and_prints_summary(self, open_url, invoke):
        sleep = Mock()
        with tempfile.TemporaryDirectory() as temp:
            jobs = pathlib.Path(temp) / "jobs.json"
            jobs.write_text(json.dumps({"bundles": [job()]}))
            log_path = jobs.with_suffix(".resources.log.json")
            paper_outcome = {"bundle": 0, "step": "PAPERS", "outcome": "found"}
            log_path.write_text(json.dumps({"outcomes": [paper_outcome]}))
            argv = ["extras", "--jobs", str(jobs), "--today", "2026-12-27", "--only", "VIDEOS"]
            stdout = io.StringIO()
            with patch.object(sys, "argv", argv), contextlib.redirect_stdout(stdout), patch.object(
                run, "candidates", functools.partial(videos.candidates, sleep=sleep)
            ):
                run.main()
            log = json.loads(log_path.read_text())

        self.assertEqual(log["outcomes"], [
            paper_outcome, {"bundle": 0, "step": "VIDEOS", "outcome": "search_failed"},
        ])
        self.assertIn("HTTP Error 429", log["failures"][0]["error"])
        self.assertEqual([call.args[0] for call in sleep.call_args_list], [1, 2, 4])
        self.assertEqual(open_url.call_count, 4)
        self.assertEqual(len(stdout.getvalue().splitlines()), 1)
        self.assertIn("search_failed=1", stdout.getvalue())
        self.assertIn("none_after_two_searches=0", stdout.getvalue())


if __name__ == "__main__":
    unittest.main()
