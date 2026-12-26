import unittest
from unittest import mock

from services.ai.automation.collect import verify_site as v

LEAD = {"organisation": "Oriental Insurance Company Limited", "name": "Administrative Officer Scale I"}
ROW = {"website_url": "https://orientalinsurance.org.in", "notice_url": "https://orientalinsurance.org.in/careers"}
PAGE = b"<html>Oriental Insurance Administrative Officer Scale I</html>"


def client(official):
    cli = mock.Mock(failures=[])
    cli.agy_json.return_value = [ROW]
    cli.muse_json.return_value = {"official": official}
    return cli


class VerifySiteTest(unittest.TestCase):
    def find(self, cli, page=PAGE):
        with mock.patch.object(v, "public_https", return_value=True), mock.patch.object(v, "fetch_bytes", return_value=page):
            return v.find_official(cli, LEAD)

    def test_accepts_a_confirmed_employer_site(self):
        self.assertEqual(self.find(client(True)), (ROW["website_url"], ROW["notice_url"]))

    def test_holds_when_the_second_model_says_no(self):
        self.assertIsNone(self.find(client(False)))

    def test_holds_when_the_page_is_about_something_else(self):
        self.assertIsNone(self.find(client(True), b"<html>Exam coaching offers</html>"))

    def test_never_opens_home_network_addresses(self):
        answers = [(2, 1, 6, "", ("192.168.1.1", 443))]
        with mock.patch.object(v.socket, "getaddrinfo", return_value=answers):
            self.assertFalse(v.public_https("https://router.example.com"))
        self.assertFalse(v.public_https("http://orientalinsurance.org.in"))


if __name__ == "__main__":
    unittest.main()
