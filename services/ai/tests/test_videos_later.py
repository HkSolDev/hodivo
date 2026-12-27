import json
import pathlib
import tempfile
import unittest
from unittest import mock
from urllib.error import HTTPError

from services.ai.automation.extras import video_cache, videos, web_videos
from services.ai.automation.publish import pending, video_backfill


class VideoSearchTest(unittest.TestCase):
    def test_a_repeated_search_is_not_paid_for_twice(self):
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(video_cache, "FILE", pathlib.Path(folder) / "c.json"):
            search = mock.Mock(return_value=[{"id": 1}])
            video_cache.cached({"q": "Reasoning  lecture"}, search)
            self.assertEqual(video_cache.cached({"q": "reasoning lecture"}, search), [{"id": 1}])
            search.assert_called_once()

    def test_the_daily_limit_keeps_the_searches_that_worked(self):
        item = {"id": {"videoId": "a" * 11}, "snippet": {"title": "t", "channelTitle": "c", "description": ""}}
        limit = HTTPError("u", 429, "quota", {}, None)

        def get(path, params, key, **_):
            if path == "videos":
                return []
            if params["q"] == "two":
                raise limit
            return [item]

        with tempfile.TemporaryDirectory() as folder, mock.patch.object(video_cache, "FILE", pathlib.Path(folder) / "c.json"), \
             mock.patch.object(videos, "get", get):
            limited = []
            found = videos.candidates([{"q": "one"}, {"q": "two"}], "key", limited=limited)
        self.assertEqual((list(found), limited), (["a" * 11], [{"q": "two"}]))

    def test_an_invented_link_is_dropped(self):
        urls = {"urls": ["https://youtu.be/" + "r" * 11, "https://www.youtube.com/watch?v=" + "f" * 11, "https://example.com"]}
        real = lambda video_id: {"videoId": video_id} if video_id == "r" * 11 else None
        with mock.patch.object(web_videos, "invoke", return_value=(urls, "agy")), mock.patch.object(web_videos, "lookup", real):
            self.assertEqual(list(web_videos.web_videos("p", [{"q": "x"}], [])), ["r" * 11])


class BackfillTest(unittest.TestCase):
    def test_only_open_jobs_without_videos_are_queued(self):
        with tempfile.TemporaryDirectory() as folder:
            queue = pathlib.Path(folder) / "q.json"
            job = pathlib.Path(folder) / "jobs.json"
            job.write_text(json.dumps({"bundles": [{"posts": [{"postName": "Clerk"}], "enrichment": {}}]}))
            with mock.patch.object(video_backfill, "QUEUE", queue):
                video_backfill.remember(str(job), "2026-12-27")
                self.assertEqual(pending.take(queue), [str(job)])
            closed = {"bundles": [{"posts": [{"applicationLastDate": "2026-01-01"}]}]}
            self.assertEqual(video_backfill.missing(closed, "2026-12-27"), [])


if __name__ == "__main__":
    unittest.main()
