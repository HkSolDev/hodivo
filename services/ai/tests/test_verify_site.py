import socket
import ssl
import unittest
from unittest import mock

from services.ai.automation.collect import public_fetch as f
from services.ai.automation.collect import verify_site as v

HOME = "https://oriental.gov.in/"
NOTICE, APPLY = HOME + "officers.pdf", HOME + "form"
LEAD = {"organisation": "Oriental Insurance Company Limited", "name": "Administrative Officer Scale I 2026",
        "advert_no": "OI/17/2026", "website_url": HOME, "notice_url": NOTICE, "apply_url": APPLY}
YES = {"notice_url": NOTICE, "apply_url": APPLY, "website_url": HOME}
PAGES = {HOME: b"Oriental Insurance", NOTICE: b"%PDF-1.7", APPLY: b"<form>Apply</form>"}


class VerifySiteTest(unittest.TestCase):
    def check(self, answers, pages=PAGES, lead=LEAD, rows=()):
        def open_page(url):
            body = pages.get(url)
            return body if isinstance(body, tuple) else (url, body) if body else None

        cli = mock.Mock(failures=[])
        cli.agy_json.return_value = list(rows)
        with mock.patch.object(v, "fetch", side_effect=open_page), \
                mock.patch.object(v, "invoke", side_effect=[(a, "checker") for a in answers]) as checker:
            result = v.verify_links(lead, cli)
        self.prompts = [c.args[2] for c in checker.call_args_list]
        self.cli = cli
        return result

    def test_links_the_checker_confirms_are_published_without_a_search(self):
        result = self.check([YES])
        self.assertEqual((result["notice_url"], result["apply_url"], result["verified_site"]), (NOTICE, APPLY, HOME))
        self.assertTrue(result["notice_pdf"] and result["notice_verified"] and result["apply_verified"])
        self.cli.agy_json.assert_not_called()
        self.assertIn(NOTICE, self.prompts[0])

    def test_an_unconfirmed_notice_is_never_kept(self):
        no = {"notice_url": None, "apply_url": APPLY, "website_url": HOME}
        result = self.check([no])
        self.assertIsNone(result["notice_url"])
        self.assertEqual(result["notice_reason"], "no_verified_notice")

    def test_a_search_offers_the_checker_more_links(self):
        better = HOME + "advert.pdf"
        result = self.check([{"apply_url": APPLY}, {"notice_url": better, "apply_url": APPLY}],
                            {**PAGES, better: b"%PDF-1.7"}, rows=[{"notice_url": better}])
        self.assertEqual((result["notice_url"], result["apply_url"]), (better, APPLY))
        self.cli.agy_json.assert_called_once()

    def test_an_apply_link_the_second_check_drops_is_not_kept(self):
        better = HOME + "advert.pdf"
        result = self.check([{"apply_url": APPLY}, {"notice_url": better, "apply_url": None}],
                            {**PAGES, better: b"%PDF-1.7"}, rows=[{"notice_url": better}])
        self.assertEqual((result["notice_url"], result["apply_url"], result["apply_verified"]), (better, None, False))

    def test_the_checker_cannot_invent_a_link(self):
        result = self.check([{"notice_url": HOME + "made-up.pdf", "apply_url": "https://evil.example/x"}])
        self.assertIsNone(result["notice_url"])
        self.assertIsNone(result["apply_url"])

    def test_dead_links_error_pages_and_homes_are_never_offered(self):
        for url, body in ((HOME + "gone", None),
                          (HOME + "err", b"404 Page not found"), (HOME + "index.html", b"Welcome")):
            with self.subTest(url=url):
                result = self.check([], {url: body}, {**LEAD, "notice_url": url, "apply_url": None, "website_url": None})
                self.assertIsNone(result["notice_url"])
                self.assertEqual(self.prompts, [])

    def test_the_checker_decides_what_a_job_site_is(self):
        url = "https://www.sarkariresult.com/post"
        result = self.check([{"notice_url": None}], {url: b"Recruitment"},
                            {**LEAD, "notice_url": url, "apply_url": None, "website_url": None})
        self.assertIsNone(result["notice_url"])
        self.assertIn(url, self.prompts[0])
        self.assertIn("never a valid answer", self.prompts[0])

    def test_a_web_address_is_not_mistaken_for_a_job_site_or_a_home(self):
        for url in ("https://recruitment.mes.gov.in/a.pdf", "https://board.gov.in/index.php?page=notice&id=5"):
            with self.subTest(url=url):
                result = self.check([{"notice_url": url}], {url: b"Recruitment"},
                                    {**LEAD, "notice_url": url, "apply_url": None, "website_url": None})
                self.assertEqual(result["notice_url"], url)

    def test_an_apply_page_that_refuses_the_server_is_kept_but_a_missing_one_is_not(self):
        portal = "https://apply.board.in/registration?app_id=1"
        for status, want in ((None, portal), (401, portal), (404, None)):
            def open_page(url, read_body=True, statuses=None):
                if url != portal:
                    return (url, PAGES[url]) if url in PAGES else None
                if read_body:
                    return None
                if status and statuses is not None:
                    statuses.append(status)
                return url, b""

            with self.subTest(status=status), mock.patch.object(v, "fetch", side_effect=open_page), \
                    mock.patch.object(v, "invoke", return_value=({**YES, "apply_url": portal}, "checker")):
                self.assertEqual(v.verify_links({**LEAD, "apply_url": portal})["apply_url"], want)

    def test_a_failed_check_holds_the_job(self):
        cli = mock.Mock(failures=[])
        cli.agy_json.return_value = []
        with mock.patch.object(v, "fetch", side_effect=lambda url: (url, PAGES[url]) if url in PAGES else None), \
                mock.patch.object(v, "invoke", side_effect=RuntimeError("all runners failed")):
            result = v.verify_links(LEAD, cli)
        self.assertIsNone(result["notice_url"])
        self.assertEqual(result["notice_reason"], "link_check_failed")
        self.assertTrue(cli.failures)

    def test_a_job_without_a_name_is_not_checked(self):
        self.assertEqual(self.check([], lead={**LEAD, "name": " "})["notice_reason"], "missing_job_identity")

    def test_malformed_model_urls_are_never_fetched(self):
        for url in (12, {}, "https://[::1", "https://example.com:99999", "https://a@b.example", "https:///example.com"):
            with self.subTest(url=url), mock.patch.object(v, "fetch") as fetch:
                lead = {**LEAD, "notice_url": url, "website_url": url, "apply_url": url}
                self.assertIsNone(v.verify_links(lead)["notice_url"])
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
