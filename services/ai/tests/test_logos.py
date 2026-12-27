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
                 mock.patch.object(logos, "live_titles", return_value={}):
                self.assertEqual(logos.prepare(path, "2026-12-26"), 1)


if __name__ == "__main__":
    unittest.main()
