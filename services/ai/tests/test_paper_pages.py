import unittest

from services.ai.automation.extras.paper_pages import pdf_anchors, shared
from services.ai.automation.extras.search import picked


class PaperPagesTest(unittest.TestCase):
    def test_only_https_pdf_links_are_collected_with_their_text(self):
        html = ('<a href="/p/2025-gs1.pdf">GS <b>Paper I</b></a><a href="/about">About</a>'
                '<a href="http://x.in/a.pdf">old</a><a href="javascript:void(0)">x.pdf</a>')
        self.assertEqual(pdf_anchors("https://site.in/papers/", html),
                         [{"url": "https://site.in/p/2025-gs1.pdf", "text": "GS Paper I", "page": "https://site.in/papers/"}])

    def test_one_long_page_does_not_push_out_the_others(self):
        big = [{"url": f"https://a.in/{i}.pdf"} for i in range(900)]
        self.assertIn({"url": "https://b.in/k.pdf"}, shared([big, [{"url": "https://b.in/k.pdf"}]]))

    def test_a_model_cannot_add_its_own_link(self):
        links = [{"url": "https://a.in/q.pdf"}]
        rows = [{"questionPaperUrl": "https://a.in/q.pdf", "answerKeyUrl": "https://a.in/made-up.pdf"},
                {"questionPaperUrl": "https://a.in/invented.pdf"}]
        self.assertEqual(picked(rows, links), [{"questionPaperUrl": "https://a.in/q.pdf", "answerKeyUrl": None}])


if __name__ == "__main__":
    unittest.main()
