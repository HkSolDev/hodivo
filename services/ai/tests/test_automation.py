"""Offline regression checks for the job automation's core transformations."""

import unittest

from services.ai.automation.collect.facts import norm_date, norm_num
from services.ai.automation.extras.papers import slug
from services.ai.automation.fill.clean import clean
from services.ai.automation.fill.settle import reshape, setpath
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

    def test_slug_normalizes_parts_and_caps_length(self):
        self.assertEqual(slug("SSC CGL", 2026, "Tier 1"), "ssc-cgl-2026-tier-1")
        self.assertLessEqual(len(slug("x" * 130)), 100)


if __name__ == "__main__":
    unittest.main()
