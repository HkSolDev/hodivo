import socket
import ssl
import subprocess
import unittest
from unittest import mock

from services.ai.automation.collect import public_fetch as f
from services.ai.automation.collect import verify_site as v
from services.ai.automation.collect.site_catalogue import KNOWN_HOSTS

LEAD = {"organisation": "Oriental Insurance Company Limited", "name": "Administrative Officer Scale I"}
ROW = {"website_url": "https://orientalinsurance.org.in", "notice_url": "https://orientalinsurance.org.in/careers"}
HOME = b"<html>Oriental Insurance</html>"
PAGE = b"<html>Administrative Officer Scale I</html>"
PDF = b"%PDF-1.7"


def client(official=True, row=ROW):
    cli = mock.Mock(failures=[])
    cli.agy_json.return_value = [row]
    cli.muse_json.return_value = {"official": official}
    return cli


class VerifySiteTest(unittest.TestCase):
    def find(self, cli, page=PAGE, home=HOME, home_url=ROW["website_url"]):
        responses = [(home_url, home), (ROW["notice_url"], page)]
        with mock.patch.object(v, "fetch", side_effect=responses):
            return v.find_official(cli, LEAD)

    def test_accepts_a_confirmed_employer_site_without_remembering_the_host(self):
        known = KNOWN_HOSTS.copy()
        self.assertEqual(self.find(client()), (ROW["website_url"], ROW["notice_url"]))
        self.assertEqual(KNOWN_HOSTS, known)

    def test_collector_can_reuse_the_verified_notice_bytes(self):
        with mock.patch.object(v, "fetch", side_effect=[(ROW["website_url"], HOME), (ROW["notice_url"], PAGE)]) as fetch:
            self.assertEqual(v.find_official_notice(client(), LEAD), (ROW["website_url"], ROW["notice_url"], PAGE))
            self.assertEqual(fetch.call_args_list, [mock.call(ROW["website_url"]), mock.call(ROW["notice_url"])])

    def test_holds_when_the_second_model_says_no(self):
        self.assertIsNone(self.find(client(False)))

    def test_holds_when_the_notice_only_partially_matches_the_job_name(self):
        self.assertIsNone(self.find(client(), b"<html>Administrative Assistant Scale I</html>"))

    def test_readable_pdf_must_name_the_job_even_with_a_homepage_link(self):
        home = HOME + b'<a href="/careers">Notice</a>'
        with mock.patch.object(v.subprocess, "run") as extract:
            extract.return_value.stdout = b"Administrative Officer Scale I"
            self.assertIsNotNone(self.find(client(), PDF))
            extract.return_value.stdout = b"Different recruitment notice"
            self.assertIsNone(self.find(client(), PDF, home))

    def test_unreadable_pdf_requires_an_actual_link_to_the_exact_url(self):
        with mock.patch.object(v.subprocess, "run", side_effect=FileNotFoundError):
            self.assertIsNone(self.find(client(), PDF))
            self.assertIsNone(self.find(client(), PDF, HOME + b'<a href="/careers?other=1">Notice</a>'))
            self.assertIsNone(self.find(client(), PDF, HOME + b'<!-- <a href="/careers">Notice</a> -->'))
            self.assertIsNotNone(self.find(client(), PDF, HOME + b'<a href="../careers">Notice</a>',
                                           home_url=ROW["website_url"] + "/home/index.html"))

    def test_blank_pdf_text_uses_the_homepage_link(self):
        result = subprocess.CompletedProcess([], 0, stdout=b"\n\f")
        with mock.patch.object(v.subprocess, "run", return_value=result):
            self.assertIsNotNone(self.find(client(), PDF, HOME + b'<a href="/careers">Notice</a>'))

    def test_the_apply_link_is_tried_before_any_search(self):
        cli = client()
        with mock.patch.object(v, "fetch", side_effect=[(ROW["website_url"], HOME), (ROW["notice_url"], PAGE)]):
            found = v.find_official(cli, {**LEAD, "website_url": ROW["website_url"], "apply_url": ROW["notice_url"]})
        self.assertEqual(found, (ROW["website_url"], ROW["notice_url"]))
        cli.agy_json.assert_not_called()

    def test_a_home_page_is_never_accepted_as_the_notice(self):
        with mock.patch.object(v, "fetch") as fetch:
            self.assertIsNone(v.find_official(client(row={**ROW, "notice_url": ROW["website_url"] + "/"}), LEAD))
        fetch.assert_not_called()

    def test_a_notice_that_redirects_to_the_home_page_is_rejected(self):
        with mock.patch.object(v, "fetch", side_effect=[(ROW["website_url"], HOME), (ROW["website_url"] + "/", PAGE)]):
            self.assertIsNone(v.find_official(client(), LEAD))

    def test_a_file_on_the_government_store_must_name_the_employer(self):
        row = {**ROW, "notice_url": "https://cdn.s3waas.gov.in/s3/uploads/notice.pdf"}
        for body, found in ((b"Oriental Insurance Administrative Officer Scale I", True),
                            (b"Another Department Administrative Officer Scale I", False)):
            with mock.patch.object(v, "fetch", side_effect=[(ROW["website_url"], HOME), (row["notice_url"], body)]):
                self.assertEqual(v.find_official(client(row=row), LEAD) is not None, found)

    def test_a_listing_page_supplies_the_link_but_is_never_the_notice(self):
        notice = "https://dept.gov.in/advert.pdf"
        listing = f'<a href="{notice}">Notice</a><a href="https://dept.gov.in/">Home</a>'.encode()
        pages = {"https://jobs.example/post": listing, "https://dept.gov.in": HOME, notice: PAGE}
        row = {"website_url": "https://dept.gov.in", "notice_url": None, "listing_url": "https://jobs.example/post"}
        with mock.patch.object(v, "fetch", side_effect=lambda url: (url, pages[url])):
            self.assertEqual(v.find_official(client(row=row), LEAD), ("https://dept.gov.in", notice))

    def test_malformed_model_urls_are_rejected_before_fetching(self):
        for url in (12, {}, "https://[::1", "https://example.com:abc", "https://example.com:99999",
                    "https://example.com:", "https://example.com/\n", "https://a@b.example", "https:///example.com"):
            for key in ROW:
                with self.subTest(key=key, url=url), mock.patch.object(v, "fetch") as fetch:
                    self.assertIsNone(v.find_official(client(row={**ROW, key: url}), LEAD))
                    fetch.assert_not_called()


def address(ip, port=443):
    return (socket.AF_INET, socket.SOCK_STREAM, socket.IPPROTO_TCP, "", (ip, port))


def response(connection, status, location=None):
    reply = connection.getresponse.return_value.__enter__.return_value
    reply.status = status
    reply.getheader.return_value = location
    return reply


class PublicFetchTest(unittest.TestCase):
    def test_rejects_other_schemes_before_resolving(self):
        with mock.patch.object(f.socket, "getaddrinfo") as dns:
            self.assertIsNone(f.fetch("file:///etc/passwd"))
        dns.assert_not_called()

    def test_rejects_nonpublic_and_empty_dns_answers(self):
        for answers in ([], [address("192.168.1.1")], [address("224.0.0.1")],
                        [address("8.8.8.8"), address("127.0.0.1")]):
            with self.subTest(answers=answers), mock.patch.object(f.socket, "getaddrinfo", return_value=answers), \
                    mock.patch.object(f, "PinnedHTTPSConnection") as connect:
                self.assertIsNone(f.fetch("https://employer.example"))
                connect.assert_not_called()

    def test_each_redirect_resolves_again_and_blocks_private_answers(self):
        public = [address("8.8.8.8")]
        with mock.patch.object(f.socket, "getaddrinfo", side_effect=[public, [address("127.0.0.1")]]) as dns, \
                mock.patch.object(f, "PinnedHTTPSConnection") as connect:
            response(connect.return_value, 302, "/new-path")
            self.assertIsNone(f.fetch("https://employer.example/start"))
            self.assertEqual(dns.call_count, 2)
            connect.assert_called_once_with("employer.example", 443, public)
            connect.return_value.close.assert_called_once()

    def test_redirect_rejects_http_and_malformed_targets(self):
        for url in ("ftp://other.example", "https://[", "https:///missing-host", "https://other.example:bad"):
            with self.subTest(url=url), mock.patch.object(f.socket, "getaddrinfo", return_value=[address("8.8.8.8")]) as dns, \
                    mock.patch.object(f, "PinnedHTTPSConnection") as connect:
                response(connect.return_value, 302, url)
                self.assertIsNone(f.fetch("https://employer.example"))
                dns.assert_called_once()

    def test_redirect_to_a_public_address_and_body_limit(self):
        a, b = [address("8.8.8.8")], [address("1.1.1.1", 8443)]
        for body, expected in ((b"1234", ("https://other.example:8443/notice?x=1", b"1234")), (b"12345", None)):
            first, second = mock.MagicMock(), mock.MagicMock()
            response(first, 301, "https://other.example:8443/notice?x=1")
            reply = response(second, 200)
            reply.read.return_value = body
            with self.subTest(body=body), mock.patch.object(f, "MAX_BYTES", 4), \
                    mock.patch.object(f.socket, "getaddrinfo", side_effect=[a, b]), \
                    mock.patch.object(f, "PinnedHTTPSConnection", side_effect=[first, second]) as connect:
                self.assertEqual(f.fetch("https://employer.example"), expected)
                self.assertEqual(connect.call_args_list, [mock.call("employer.example", 443, a),
                                                         mock.call("other.example", 8443, b)])
                second.request.assert_called_once_with("GET", "/notice?x=1", headers={"User-Agent": f.UA})
                reply.read.assert_called_once_with(5)

    def test_pins_the_socket_and_uses_the_hostname_for_validated_tls(self):
        checked = address("8.8.8.8", 8443)
        context = ssl.create_default_context()
        self.assertTrue(context.check_hostname)
        self.assertEqual(context.verify_mode, ssl.CERT_REQUIRED)
        with mock.patch.object(f.socket, "socket") as sock, mock.patch.object(f.socket, "getaddrinfo") as dns, \
                mock.patch.object(f.ssl, "create_default_context", return_value=context), \
                mock.patch.object(context, "wrap_socket") as tls:
            connection = f.PinnedHTTPSConnection("employer.example", 8443, [checked])
            connection.connect()
            connected_socket = sock.return_value
            connected_socket.connect.assert_called_once_with(checked[4])
            dns.assert_not_called()
            tls.assert_called_once_with(connected_socket, server_hostname="employer.example")


class PlainHttpTest(unittest.TestCase):
    PRIVATE = [(2, 1, 6, "", ("192.168.1.1", 80))]
    PUBLIC = [(2, 1, 6, "", ("93.184.216.34", 80))]

    def test_plain_http_is_allowed_only_to_public_addresses(self):
        with mock.patch.object(f.socket, "getaddrinfo", return_value=self.PRIVATE):
            self.assertIsNone(f.fetch("http://router.example.com", read_body=False))

    def test_a_link_that_cannot_be_opened_is_still_kept(self):
        with mock.patch.object(f.socket, "getaddrinfo", return_value=self.PUBLIC), \
             mock.patch.object(f, "connect_checked", side_effect=OSError("refused")):
            self.assertEqual(f.fetch("http://dept.gov.in/n", read_body=False), ("http://dept.gov.in/n", b""))
            self.assertIsNone(f.fetch("http://dept.gov.in/n"))


if __name__ == "__main__":
    unittest.main()
