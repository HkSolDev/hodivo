import io
import unittest
from unittest import mock

from services.ai.automation import site_api
from services.ai.automation.collect import site_catalogue


class CatalogueTest(unittest.TestCase):
    def test_one_slow_reply_does_not_end_the_run(self):
        replies = [TimeoutError("slow"), io.BytesIO(b'{"data": [], "pagination": {"totalItems": 0}}')]
        with mock.patch.object(site_api.urllib.request, "urlopen", side_effect=replies):
            self.assertEqual(site_catalogue.fetch_catalogue(), [])


if __name__ == "__main__":
    unittest.main()
