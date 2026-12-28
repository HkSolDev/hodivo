"""Offline regression checks for the job automation's core transformations."""

import unittest
from unittest import mock

from services.ai.automation.collect.facts import norm_date, norm_num
from services.ai.automation.extras.papers import slug
from services.ai.automation.fill.clean import clean
from services.ai.automation.extras.papers import validated_papers
from services.ai.automation.fill.run import is_called_off
from services.ai.automation.fill.settle import bits_of, reshape, setpath
from services.ai.automation.publish.hold_rules import hold_back


class AutomationTests(unittest.TestCase):
    def test_reshape_keeps_long_list_values_and_structured_fields(self):
        old = {"items": ["old"]}
        new = {"items": ["a detailed replacement item that should remain unchanged"]}
        self.assertEqual(reshape(old, new), old)
        self.assertEqual(reshape({"a": 1, "b": 2}, {"a": 3}), {"a": 3, "b": 2})

    def test_setpath_accepts_bracket_and_implicit_single_post_paths(self):
        bundle = {"posts": [{"postName": "Old", "vacancies": 10}]}
        setpath(bundle, "posts[0].vacancies", 12)
        setpath(bundle, "postName", "New")
        self.assertEqual(bundle["posts"][0], {"postName": "New", "vacancies": 12})
        self.assertIsNone(norm_date("2026-02-30"))
        self.assertEqual(norm_num("₹ 1,200"), 1200)

    def test_clean_replaces_a_home_page_with_the_checked_notice(self):
        bundle = {"source": {"name": "Dept", "url": "https://dept.gov.in/", "officialSiteUrl": "https://dept.gov.in/"}}
        clean(bundle, {"notice_url": "https://dept.gov.in/advert.pdf"})
        self.assertEqual(bundle["source"]["url"], "https://dept.gov.in/advert.pdf")
        self.assertEqual(bundle["source"]["officialSiteUrl"], "https://dept.gov.in/")

    def test_clean_sets_source_and_importer_supported_shapes(self):
        bundle = {"posts": [{"postName": "Clerk [Advt 2/26]", "seoTitle": "A title", "reviewedDetails": {"fee_rules": {"amount": 500}}}]}
        item = {"facts": {"organisation": "Board"}, "notice_url": "https://board.gov.in/notice"}
        clean(bundle, item)
        self.assertEqual(bundle["source"], {"name": "Board", "url": "https://board.gov.in/notice"})
        self.assertEqual(bundle["posts"][0]["postName"], "Clerk")
        self.assertIsNone(bundle["posts"][0]["categoryRelaxationRules"])
        self.assertEqual(bundle["posts"][0]["reviewedDetails"]["fee_rules"], [{"amount": 500}])

    def test_hold_rules_drop_duplicate_ads_and_serving_staff_posts(self):
        data = {"bundles": [
            {"posts": [{"postName": "A", "reviewedDetails": {"advertisement_number": "AD 1"}}]},
            {"posts": [
                {"postName": "B", "reviewedDetails": {"advertisement_number": "AD 1"}},
            ]},
            {"posts": [{"postName": "C", "reviewedDetails": {"employment_type": "Deputation"}}]},
        ]}
        held = hold_back(data)
        self.assertEqual([post["postName"] for b in data["bundles"] for post in b["posts"]], ["A"])
        self.assertEqual(len(held), 2)
        self.assertIn("C: serving government staff only", held)

    def test_two_recruiters_may_use_the_same_advertisement_number(self):
        def bundle(name, post):
            return {"source": {"name": name, "url": f"https://{name[:3]}-{post}.gov.in"},
                    "posts": [{"postName": post, "reviewedDetails": {"advertisement_number": "01/2026"}}]}

        data = {"bundles": [bundle("AIIMS Jodhpur", "Nurse"), bundle("Rajasthan High Court", "Clerk"),
                            bundle("AIIMS, Jodhpur", "Tutor"), bundle("Kota University", "Nurse")]}
        hold_back(data)
        self.assertEqual([b["posts"][0]["postName"] for b in data["bundles"]], ["Nurse", "Clerk", "Nurse"])

    def test_a_refused_correction_does_not_settle_the_dispute(self):
        bundle = {"posts": [{"vacancies": 5, "pay": {"level": 2, "grade": "B"}}]}
        self.assertFalse(setpath(bundle, "posts.0.vacancies", "about ten"))
        self.assertFalse(setpath(bundle, "posts.0.missing", 1))
        self.assertTrue(setpath(bundle, "vacancies", 5))
        self.assertTrue(setpath(bundle, "posts[0].pay", {"level": 2}))
        self.assertFalse(setpath(bundle, "posts[0].pay", {"level": "high", "grade": "C"}))
        self.assertEqual(bits_of(bundle, "vacancies"), bits_of(bundle, "posts[0].vacancies"))

    def test_only_a_stated_cancellation_calls_a_post_off(self):
        open_posts = ["The application will be cancelled if the fee is unpaid.", "Attach a cancelled cheque.",
                      "Candidature is cancelled if documents are false."]
        for text in open_posts:
            self.assertFalse(is_called_off({"postName": "Clerk", "notes": [text]}), text)
        for text in ["The recruitment has been cancelled.", "Interview postponed until further notice.",
                     "The recruitment was cancelled.", "The recruitment is now cancelled."]:
            self.assertTrue(is_called_off({"postName": "Clerk", "reviewedDetails": {"notes": text}}), text)
        self.assertTrue(is_called_off({"postName": "Clerk (Postponed)"}))

    def test_an_answer_key_is_final_only_when_the_key_says_so(self):
        def status(title, key):
            with mock.patch("services.ai.automation.extras.papers.pdf", return_value=True):
                rows = validated_papers([{"questionPaperUrl": "https://x.gov.in/p.pdf", "answerKeyUrl": key,
                                          "year": 2025, "title": title}], [{"examKey": "x", "postName": "Clerk"}], [])
            return rows[0]["answerKeyStatus"]

        self.assertEqual(status("Clerk Final Exam 2025", "https://x.gov.in/key.pdf"), "PROVISIONAL")
        self.assertEqual(status("Clerk 2025", "https://x.gov.in/Final_Answer_Key.pdf"), "FINAL")

    def test_slug_normalizes_parts_and_caps_length(self):
        self.assertEqual(slug("SSC CGL", 2026, "Tier 1"), "ssc-cgl-2026-tier-1")
        self.assertLessEqual(len(slug("x" * 130)), 100)


if __name__ == "__main__":
    unittest.main()
