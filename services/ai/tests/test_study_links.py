import unittest

from services.ai.automation.extras.study import TAG, validated_study


class StudyLinkTest(unittest.TestCase):
    def test_a_named_recommendation_gets_a_search_link_and_an_unsupported_one_is_dropped(self):
        dropped = []
        rows = validated_study([
            {"title": "Clerk  Guide", "author": "A Writer", "url": None, "recommendedBy": "a forum"},
            {"title": "Unbacked Guide", "url": None},
            {"title": "Listed Guide", "url": "https://amazon.in/x/dp/B012345678"},
        ], [{"examKey": "clerk"}], dropped)
        self.assertEqual([r["affiliateUrl"] for r in rows], [
            f"https://www.amazon.in/s?k=Clerk%20Guide%20A%20Writer&tag={TAG}",
            f"https://www.amazon.in/dp/B012345678?tag={TAG}",
        ])
        self.assertEqual(len(dropped), 1)


if __name__ == "__main__":
    unittest.main()
