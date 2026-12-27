import unittest
from unittest import mock

from services.ai.automation.extras import link_checks


class LinkChecksTest(unittest.TestCase):
    def test_an_internal_address_is_never_requested_or_followed(self):
        with mock.patch.object(link_checks, "urlopen") as opened:
            self.assertFalse(link_checks.pdf("https://127.0.0.1/a.pdf"))
        opened.assert_not_called()
        handler = link_checks.PublicRedirects()
        self.assertIsNone(handler.redirect_request(None, None, 302, "", {}, "http://169.254.169.254/latest"))


if __name__ == "__main__":
    unittest.main()
