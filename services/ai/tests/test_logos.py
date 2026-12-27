import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from services.ai.automation.publish import logos


class PrepareTest(unittest.TestCase):
    def test_a_slow_site_does_not_stop_publishing(self):
        bundle = {"posts": [{"organization": "OICL", "applicationLastDate": "2027-01-09"}], "source": {}}
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "jobs.json"
            path.write_text(json.dumps({"bundles": [bundle]}))
            with mock.patch.object(logos, "known_logos", side_effect=TimeoutError("slow")), \
                 mock.patch.object(logos, "hold_back", return_value=[]), \
                 mock.patch.object(logos, "find_logo", return_value=None), \
                 mock.patch.object(logos, "live_jobs", return_value=[]):
                self.assertEqual(logos.prepare(path, "2026-12-26"), 1)

    def test_a_recruiter_is_searched_once(self):
        post = {"organization": "CUP", "applicationLastDate": "2027-01-09"}
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "jobs.json"
            path.write_text(json.dumps({"bundles": [{"posts": [post, dict(post)], "source": {}}]}))
            with mock.patch.object(logos, "known_logos", return_value={}), \
                 mock.patch.object(logos, "hold_back", return_value=[]), \
                 mock.patch.object(logos, "usable_logo", return_value=False), \
                 mock.patch.object(logos, "find_logo", return_value=None) as search, \
                 mock.patch.object(logos, "live_jobs", return_value=[]):
                logos.prepare(path, "2026-12-26")
        self.assertEqual(search.call_count, 1)

    def test_only_a_real_https_picture_is_a_logo(self):
        url = "https://college.ac.in/logo.png"
        with mock.patch.object(logos, "fetch", return_value=(url, b"\x89PNG....")):
            self.assertTrue(logos.usable_logo(url))
            self.assertFalse(logos.usable_logo("http://college.ac.in/logo.png"))
        for body in (b"<!DOCTYPE html>", b'<?xml version="1.0"?><Error/>', b"RIFF0000WAVE"):
            with mock.patch.object(logos, "fetch", return_value=(url, body)):
                self.assertFalse(logos.usable_logo(url))


if __name__ == "__main__":
    unittest.main()
