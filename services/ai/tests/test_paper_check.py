import unittest
from unittest import mock

from services.ai.automation.extras import paper_check


class PaperCheck(unittest.TestCase):
    def test_code_decides_from_what_the_model_saw(self):
        self.assertEqual(paper_check.verdict({"sameExam": True, "yearPrinted": 2025}, 2025), "confirmed")
        self.assertEqual(paper_check.verdict({"sameExam": True, "yearPrinted": 2024}, 2025), "wrong")
        self.assertEqual(paper_check.verdict({"sameExam": False, "yearPrinted": None}, 2025), "wrong")
        self.assertEqual(paper_check.verdict({"sameExam": True, "yearPrinted": None}, 2025), "unchecked")
        self.assertEqual(paper_check.verdict(None, 2025), "unchecked")

    def test_only_a_wrong_paper_is_dropped(self):
        rows = [{"year": 1, "questionPaperReaderUrl": u} for u in ("a", "b", "c")]
        results = {"a": "confirmed", "b": "wrong", "c": "unchecked"}
        dropped = []
        with mock.patch.object(paper_check, "check_paper", lambda row, *_: results[row["questionPaperReaderUrl"]]):
            kept = paper_check.checked_papers(rows, "", 0, dropped, [])
        self.assertEqual([r["questionPaperReaderUrl"] for r in kept], ["a", "c"])
        self.assertEqual(dropped[0]["url"], "b")

    def test_a_pdf_that_will_not_open_stays_unchecked(self):
        with mock.patch.object(paper_check, "fetch", return_value=None):
            self.assertEqual(paper_check.check_paper({"year": 2025}, "", float("inf"), []), "unchecked")


if __name__ == "__main__":
    unittest.main()
