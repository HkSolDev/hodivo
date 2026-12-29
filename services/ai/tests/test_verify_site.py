import socket
import ssl
import unittest
from unittest import mock

from services.ai.automation.collect import public_fetch as f
from services.ai.automation.collect import verify_site as v

HOME = "https://oriental.gov.in/"
NOTICE, APPLY = HOME + "officers", HOME + "form"
LEAD = {"organisation": "Oriental Insurance Company Limited", "name": "Administrative Officer Scale I 2026",
        "advert_no": "OI/17/2026", "website_url": HOME, "notice_url": NOTICE, "apply_url": APPLY}
JOB = b"Oriental Insurance Administrative Officer Scale I recruitment 2026 "
PAGE = JOB + b"Advertisement No. OI/17/2026"
FORM = JOB + b"<form>Apply online</form>"
PDF = b"%PDF-1.7"


class VerifySiteTest(unittest.TestCase):
    def check(self, pages, lead=LEAD, rows=()):
        def open_page(url):
            body = pages.get(url)
            return body if isinstance(body, tuple) else (url, body) if body else None

        cli = mock.Mock()
        cli.agy_json.return_value = list(rows)
        with mock.patch.object(v, "fetch", side_effect=open_page) as fetch:
            result = v.verify_links(lead, cli)
        cli.muse_json.assert_not_called()
        self.assertEqual(cli.agy_json.call_count, 0 if all(result[k] for k in ("notice_verified", "apply_verified"))
                         and not rows else 1)
        self.assertEqual(len({call.args[0] for call in fetch.call_args_list}), fetch.call_count)
        return result

    def test_supplied_links_need_no_search_and_follow_redirects(self):
        result = self.check({NOTICE: PAGE, APPLY: FORM}, {**LEAD, "website_url": None})
        self.assertEqual((result["notice_url"], result["apply_url"]), (NOTICE, APPLY))
        self.assertTrue(result["notice_verified"] and result["apply_verified"])

    def test_specific_links_survive_weak_proof_and_verified_search_results_replace_them(self):
        pages = {NOTICE: b"Advertisement 2026 for specialists", APPLY: b"Sign in"}
        weak = self.check(pages)
        self.assertEqual((weak["notice_url"], weak["apply_url"]), (NOTICE, APPLY))
        for role in ("notice", "apply"):
            self.assertIs(weak[role + "_verified"], False)
            self.assertTrue(weak[role + "_reason"])
        better = {"notice_url": HOME + "post", "apply_url": HOME + "submit"}
        docs = {}
        pages.update({better["notice_url"]: PAGE, better["apply_url"]: FORM})
        with mock.patch.object(v, "fetch", side_effect=lambda url: (url, pages[url]) if url in pages else None):
            result = v.verify_links(LEAD, mock.Mock(agy_json=mock.Mock(return_value=[better])), docs=docs)
        self.assertEqual((result["notice_url"], result["apply_url"]), (better["notice_url"], better["apply_url"]))
        self.assertTrue(result["notice_verified"] and result["apply_verified"])
        self.assertEqual(docs, {better["notice_url"]: PAGE})

    def test_error_and_conflicting_adverts_never_fall_back(self):
        for body in (b"403 Forbidden", b"Error 404", b"502 Bad Gateway", b"Page not found", b"Advt 18",
                     PAGE + b" Advertisement No. OI/18/2026", b"Notification No: OI-18-2026"):
            with self.subTest(body=body):
                result = self.check({NOTICE: body, APPLY: body})
                self.assertIsNone(result["notice_url"])
                self.assertIsNone(result["apply_url"])
        for suffix in (b"OI / 17 / 2026", b"OI/17/2026. Apply online", b"OI.17.2026. Last date"):
            with self.subTest(suffix=suffix):
                self.assertTrue(self.check({NOTICE: JOB + b"Advertisement No. " + suffix})["notice_verified"])

    def test_only_named_working_external_portal_can_be_a_home(self):
        portal = "https://forms.example.com/"
        for target, body, expected in ((portal, b"Candidate login", portal), (portal, None, None),
                                       (portal, b"Welcome to Example company", None),
                                       (portal, b"Service unavailable", None), (portal, (HOME, FORM), None),
                                       (HOME, FORM, None), (HOME + "index.html", FORM, None),
                                       (portal + "start", (portal, FORM), None)):
            notice = PAGE + f' Apply at {target}'.encode()
            with self.subTest(target=target, body=body):
                result = self.check({NOTICE: notice, target: body})
                self.assertEqual(result["apply_url"], expected)
                self.assertFalse(result["apply_verified"])
        self.assertIsNone(self.check({NOTICE: PAGE, APPLY: (portal, FORM)})["apply_url"])
        weak = b"Apply at " + portal.encode()
        result = self.check({NOTICE: weak, portal: b"Candidate sign in"})
        self.assertEqual(result["apply_url"], portal)
        self.assertFalse(result["notice_verified"] or result["apply_verified"])
        with mock.patch.object(v, "pdf_text", return_value=PAGE.decode() + " Apply at " + portal):
            self.assertEqual(self.check({NOTICE: PDF, portal: b"Login"})["apply_url"], portal)

    def test_recruiter_button_never_saves_a_redirect_to_home_or_wrong_ad(self):
        button = JOB + b'<a href="/portal">Apply online</a>'
        for body in ((HOME, FORM), JOB + b"Registration Advt. OI/18/2026"):
            with self.subTest(body=body):
                self.assertIsNone(self.check({APPLY: button, HOME + "portal": body})["apply_url"])

    def test_home_exception_follows_the_winning_notice_and_application_context(self):
        portal = "https://forms.example.com/"
        button = b'<a href="https://forms.example.com/">Apply Online</a>'
        for text in (b"For help visit ", b"Apply by post. For help visit "):
            pages = {NOTICE: PAGE + b". " + text + portal.encode(), portal: b"Welcome to support"}
            self.assertIsNone(self.check(pages)["apply_url"])
        pages = {NOTICE: b"Specialist positions open in May. " + button, portal: b"Login"}
        weak = self.check(pages)
        self.assertEqual((weak["notice_url"], weak["apply_url"]), (NOTICE, portal))
        self.assertFalse(weak["notice_verified"])
        better = HOME + "better"
        for search in (True, False):
            with self.subTest(search=search):
                lead = LEAD if search else {**LEAD, "apply_url": better}
                rows = [{"notice_url": better}] if search else []
                result = self.check({**pages, better: PAGE}, lead, rows)
                self.assertEqual(result["notice_url"], better)
                self.assertIsNone(result["apply_url"])
        for generic in (b"Careers", b"Latest recruitment", button,
                        b"<div>" + PAGE + b"</div><div>Clerk recruitment 2026</div>"):
            result = self.check({NOTICE: generic, APPLY: generic, portal: b"Login"})
            self.assertIsNone(result["notice_url"])
            self.assertIsNone(result["apply_url"])

    def test_homepages_unrelated_listings_errors_and_apply_only_pages_fail_closed(self):
        for page in ((HOME, PAGE), (HOME + "index.html", PAGE), (HOME + "home.php", PAGE),
                     (HOME + "index.htm", PAGE), None, FORM, b"Access denied " + PAGE, b"Latest recruitment",
                     JOB + b"Advt No. OI/18/2026", b"Other University recruitment OI/17/2026",
                     ("https://freejobalert.com/x", PAGE)):
            with self.subTest(page=page):
                result = self.check({NOTICE: page})
                self.assertIsNone(result["notice_url"])
                self.assertTrue(result["notice_reason"])

    def test_post_plus_date_and_advertisement_are_independent_proofs(self):
        lead = {**LEAD, "name": "Administrative Officer", "last_date": "2026-12-31"}
        for line in (b"Recruitment OI-17-2026", b"Administrative Officer recruitment 2026",
                     b"Administrative Officer recruitment closes 31/12/2026"):
            with self.subTest(line=line):
                self.assertEqual(self.check({NOTICE: b"Oriental Insurance " + line}, lead)["notice_url"], NOTICE)
        for page in (b"Oriental Insurance junior officer recruitment 2026",
                     b"Oriental Insurance Administrative Officer recruitment 2025",
                     JOB.replace(b"2026", b"2025") + b"<footer>2026</footer>"):
            with self.subTest(page=page):
                weak = self.check({NOTICE: page}, lead)
                self.assertEqual(weak["notice_url"], NOTICE)
                self.assertFalse(weak["notice_verified"])

    def test_only_a_matching_official_row_can_identify_a_scan(self):
        cdn = "https://cdnbbsr.s3waas.gov.in/n.pdf"
        # A home page split only at its menu makes one "row" of the whole page, which names every job.
        whole_page = PAGE + b" Institute news and events" * 100
        for text, verified in ((b"Notice", False), (b"Different recruitment", False), (whole_page, False), (PAGE, True)):
            row = b'<tr><td>' + text + b'</td><td><a href="' + cdn.encode() + b'">PDF</a></td></tr>'
            with self.subTest(text=text), mock.patch.object(v, "pdf_text", return_value=""):
                result = self.check({HOME: row, cdn: PDF}, {**LEAD, "notice_url": cdn})
                self.assertEqual(result["notice_url"], cdn)
                self.assertIs(result["notice_verified"], verified)
                self.assertTrue(result["notice_pdf"])

    def test_broken_pdf_and_copycat_website_are_not_proof(self):
        with mock.patch.object(v, "pdf_text", side_effect=FileNotFoundError):
            self.assertIsNone(self.check({HOME: PAGE + b'<a href="/officers">Notice</a>', NOTICE: PDF})["notice_url"])
        host = "https://orientaljobs.example/"
        result = self.check({host: PAGE, host + "job": PAGE}, {**LEAD, "website_url": host, "notice_url": host + "job"})
        self.assertIsNone(result["notice_url"])

    def test_weak_readable_pdf_cannot_use_the_matching_row_as_proof(self):
        with mock.patch.object(v, "pdf_text") as extract:
            extract.return_value = "Unrelated notice"
            result = self.check({HOME: PAGE + b'<a href="/officers">Notice</a>', NOTICE: PDF})
            self.assertEqual(result["notice_url"], NOTICE)
            self.assertFalse(result["notice_verified"])
            extract.return_value = PAGE.decode()
            self.assertTrue(self.check({NOTICE: PDF})["notice_pdf"])

    def test_external_portal_needs_recruiter_link_and_working_job_form(self):
        portal = "https://forms.example.com/register"
        for href, body, expected in (("/other", FORM, None), (portal, FORM.replace(b"Insurance", b"Bank"), None),
                                     (portal, b"Sign in", None), (portal, None, None),
                                     (portal, FORM, portal)):
            notice = PAGE + f'<a href="{href}">Apply online</a>'.encode()
            with self.subTest(href=href, body=body):
                result = self.check({NOTICE: notice, portal: body}, {**LEAD, "apply_url": portal})
                self.assertEqual(result["notice_url"], NOTICE)
                self.assertEqual(result["apply_url"], expected)
                if not expected:
                    self.assertTrue(result["apply_reason"])

    def test_apply_button_checks_its_destination_and_does_not_replace_a_notice(self):
        button = JOB + b'<a href="/portal">Apply online</a>'
        for body, expected in ((None, None), (b"Sign in", None), (JOB + b"Registration", APPLY)):
            with self.subTest(body=body):
                result = self.check({APPLY: button, HOME + "portal": body})
                self.assertIsNone(result["notice_url"])
                self.assertEqual(result["apply_url"], expected)
        navigation = b'<form><input type="search"></form>'
        result = self.check({NOTICE: PAGE + navigation, APPLY: button, HOME + "portal": FORM})
        self.assertEqual((result["notice_url"], result["apply_url"]), (NOTICE, HOME + "portal"))

    def test_third_party_scan_label_never_proves_a_file(self):
        cdn = "https://cdnbbsr.s3waas.gov.in/n.pdf"
        listing = "https://freejobalert.com/list"
        row = b'<tr>' + PAGE + b'<a href="' + cdn.encode() + b'">PDF</a></tr>'
        with mock.patch.object(v, "pdf_text", return_value=""):
            result = self.check({listing: row, cdn: PDF}, {**LEAD, "notice_url": listing})
            self.assertIsNone(result["notice_url"])

    def test_job_cards_count_recruitments_not_deadlines(self):
        one = b"<div>" + PAGE + b"</div><div>Applications close 31 December 2026</div>"
        self.assertTrue(self.check({NOTICE: one})["notice_verified"])
        for tag in ("section", "article"):
            cards = f"<{tag}>{PAGE.decode()}</{tag}><{tag}>Clerk recruitment 2026</{tag}>"
            with self.subTest(tag=tag):
                self.assertIsNone(self.check({NOTICE: cards.encode()})["notice_url"])

    def test_listing_supplies_links_only_and_redirects_are_resolved_first(self):
        listing = "https://freejobalert.com/list"
        wrapper = "https://www.google.com/url?q=test"
        pages = {listing: PAGE + f'<a href="{wrapper}">Notification</a>'.encode(),
                 wrapper: (NOTICE, PAGE), APPLY: FORM}
        result = self.check(pages, {**LEAD, "notice_url": None}, [{"listing_url": listing}])
        self.assertEqual((result["notice_url"], result["apply_url"]), (NOTICE, APPLY))

    def test_wrong_recruiter_advert_row_or_generic_subscription_form(self):
        for body in (JOB + b"Advt. OI/18/2026", JOB.replace(b"Insurance", b"Bank"),
                     b"<tr>" + PAGE + b"</tr><tr>Clerk recruitment 2026</tr>",
                     b"<li>Oriental Insurance Administrative Officer 2025</li><li>Nurse Recruitment 2026</li>",
                     b"Other Firm notice OI/17/2026"):
            with self.subTest(body=body):
                self.assertIsNone(self.check({HOME: PAGE, NOTICE: body})["notice_url"])
        for control in (b"Apply <form>Subscribe for alerts</form>", b"<form>Register for alerts</form>"):
            self.assertIsNone(self.check({APPLY: PAGE + control})["apply_url"])

    def test_malformed_model_urls_are_rejected_before_fetching(self):
        for url in (12, {}, "https://[::1", "https://example.com:abc", "https://example.com:99999",
                    "https://example.com:", "https://example.com/\n", "https://a@b.example", "https:///example.com"):
            with self.subTest(url=url), mock.patch.object(v, "fetch") as fetch:
                self.assertIsNone(v.verify_links({**LEAD, "notice_url": url, "website_url": url, "apply_url": url})["notice_url"])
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


class SearchResultTest(unittest.TestCase):
    def test_an_unrelated_document_found_by_search_is_not_kept(self):
        pdf = "https://example.gov.in/holidays-2026.pdf"
        cli = mock.Mock()
        cli.agy_json.return_value = [{"notice_url": pdf}]
        with mock.patch.object(v, "fetch", return_value=(pdf, b"%PDF-1.4")), \
                mock.patch.object(v, "notice_text", return_value="List of holidays"):
            got = v.verify_links({"name": "Research Associate", "organisation": "Example Institute"}, cli)
        self.assertIsNone(got["notice_url"])


class NamedPortalTest(unittest.TestCase):
    def test_a_portal_written_without_https_is_read_from_the_notice(self):
        text = "Eligible candidates shall register on the Apprenticeship portal www.apprenticeshipindia.gov.in."
        found = list(v.links("https://example.gov.in/n.pdf", b"%PDF", text))
        self.assertEqual(found[0][0], "https://www.apprenticeshipindia.gov.in/")
        self.assertTrue(v.PORTAL.search(found[0][1]))


class NoticeWordingTest(unittest.TestCase):
    def test_our_job_title_need_not_appear_word_for_word(self):
        lead = {"name": "Graduate Apprenticeship — Zoology Lab [8345]", "organisation": "Ranchi University",
                "last_date": "2027-01-05"}
        self.assertTrue(v.matches("Graduate apprenticeship, apply by 05.01.2027", lead))
        self.assertFalse(v.matches("Tender for furniture, closes 05.01.2027", lead))

    def test_a_sister_institute_is_not_the_employer(self):
        text = "Sri Venkateswara Institute of Medical Sciences invites applications from all"
        self.assertFalse(v.mentions(text, "All India Institute of Medical Sciences Deoghar"))



if __name__ == "__main__":
    unittest.main()
