import json
import pathlib
import tempfile
import unittest
from unittest import mock

from services.ai.automation import run


class PublishJobsTest(unittest.TestCase):
    def test_papers_are_still_sent_when_a_job_is_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            (pathlib.Path(folder) / "jobs.papers.json").write_text(json.dumps({"papers": [{}]}))
            results = [mock.Mock(returncode=1), mock.Mock(returncode=0)]
            with mock.patch.object(run, "ROOT", pathlib.Path(folder)), \
                    mock.patch.object(run.subprocess, "run", side_effect=results) as ran:
                self.assertFalse(run.publish_jobs("jobs.json"))
            self.assertEqual(ran.call_count, 2)


if __name__ == "__main__":
    unittest.main()
