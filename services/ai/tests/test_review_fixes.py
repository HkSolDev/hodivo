import json
import pathlib
import tempfile
import threading
import unittest
from unittest import mock

from services.ai.automation.collect import public_fetch, verify_site as v
from services.ai.automation.collect.duplicates import past_walk_in
from services.ai.automation.fill.run import is_called_off
from services.ai.automation.publish import logos

LEAD = {"organisation": "Board", "name": "Officer 2026", "apply_url": "https://board.gov.in/apply?job=42"}


class CodexReviewTest(unittest.TestCase):
    def verify(self, final):
        with mock.patch.object(v, "fetch", return_value=(final, b"Apply")), \
                mock.patch.object(v, "invoke", return_value=({"apply_url": LEAD["apply_url"]}, "checker")):
            return v.verify_links(LEAD)["apply_url"]

    def test_the_approved_address_is_published_not_where_the_server_was_sent(self):
        self.assertEqual(self.verify("https://board.gov.in/login"), LEAD["apply_url"])
        self.assertIsNone(self.verify("https://www.sarkariresult.com/x"))

    def test_a_job_notice_that_says_403_or_forbidden_is_not_an_error_page(self):
        for body in (b"403 vacancies for Nurses", b"Use of mobile phones is forbidden"):
            with self.subTest(body=body), mock.patch.object(v, "fetch", return_value=("https://a.gov.in/n", body)):
                self.assertIsNotNone(v.open_link("https://a.gov.in/n"))
        for body in (b"403 Forbidden", b"Error 404", b"404 Not Found"):
            with self.subTest(body=body), mock.patch.object(v, "fetch", return_value=("https://a.gov.in/n", body)):
                self.assertIsNone(v.open_link("https://a.gov.in/n"))

    def test_a_download_that_never_ends_is_cut_off(self):
        cut = threading.Event()
        connection = mock.MagicMock()
        connection.sock.shutdown.side_effect = lambda how: cut.set()
        reply = connection.getresponse.return_value.__enter__.return_value
        reply.status = 200
        reply.read.side_effect = lambda size: cut.wait(5) and b"part"
        address = [(2, 1, 6, "", ("93.184.216.34", 443))]
        with mock.patch.object(public_fetch, "DEADLINE", 0.05), \
                mock.patch.object(public_fetch, "public_addresses", return_value=address), \
                mock.patch.object(public_fetch, "PinnedHTTPSConnection", return_value=connection):
            self.assertIsNone(public_fetch.fetch("https://slow.example/logo.png"))
        self.assertTrue(cut.is_set())

    def test_a_blank_or_expired_copy_does_not_remove_the_full_one(self):
        def bundle(**post):
            return {"source": {"name": "Board", "url": "https://board.gov.in/n"},
                    "posts": [{"postName": "Assistant", "organization": "Board",
                               "reviewedDetails": {"advertisement_number": "1/26"}, **post}]}
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(logos, "known_logos", return_value={}), \
                mock.patch.object(logos, "live_jobs", return_value=[]), mock.patch.object(logos, "find_logo", return_value=None), \
                mock.patch("builtins.print"):
            path = pathlib.Path(folder) / "jobs.json"
            for first in (bundle(), bundle(vacancies=4, applicationLastDate="2026-01-01")):
                path.write_text(json.dumps({"bundles": [first, bundle(vacancies=4)]}))
                self.assertEqual(logos.prepare(path, "2026-12-29"), 1)

    def test_a_walk_in_with_days_left_is_still_open(self):
        import datetime
        today = datetime.date(2026, 12, 29)
        self.assertFalse(past_walk_in("Walk-in 28 December 2026 to 31 December 2026", today))
        self.assertTrue(past_walk_in("Walk-in 1 December 2026", today))

    def test_a_rescheduled_interview_is_not_called_off(self):
        note = "The interview was postponed and is now rescheduled for 31 December 2026."
        self.assertFalse(is_called_off({"postName": "Officer", "conditions": note}))
        self.assertTrue(is_called_off({"postName": "Officer", "conditions": "The interview was postponed."}))


if __name__ == "__main__":
    unittest.main()
