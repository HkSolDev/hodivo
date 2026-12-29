import unittest
from unittest import mock

from services.ai.automation import page_tool


class PageTool(unittest.TestCase):
    def test_a_page_gives_its_text_and_pdf_links(self):
        html = b'<a href="/a.pdf">SSC 2024</a><a href="/about">About</a>'
        with mock.patch.object(page_tool, "fetch", return_value=("https://a.in/p", html)):
            text = page_tool.reply("tools/call", {"arguments": {"url": "https://a.in/p"}})["content"][0]["text"]
        self.assertIn("https://a.in/a.pdf", text)
        self.assertIn("SSC 2024 About", text)
        self.assertNotIn("/about", text)

    def test_a_long_link_list_is_cut_between_links(self):
        links = [{"url": f"https://a.in/{i}.pdf"} for i in range(900)]
        kept = page_tool.links_within(links, 500)
        self.assertTrue(0 < len(kept) < 900)

    def test_a_refused_or_missing_url_is_an_answer_not_a_crash(self):
        with mock.patch.object(page_tool, "fetch", return_value=None):
            self.assertIn("Could not open", page_tool.read("http://127.0.0.1/"))

    def test_the_government_run_gets_no_pdf_text(self):
        with mock.patch.object(page_tool, "fetch", return_value=("https://a.in/n.pdf", b"%PDF-1.7")), \
                mock.patch.dict("os.environ", {page_tool.NO_PDF_TEXT: "1"}), \
                mock.patch.object(page_tool, "pdf_text") as extract:
            self.assertIn("not read", page_tool.read("https://a.in/n.pdf"))
        extract.assert_not_called()
        self.assertIn("Give a url", page_tool.reply("tools/call", {})["content"][0]["text"])


if __name__ == "__main__":
    unittest.main()
