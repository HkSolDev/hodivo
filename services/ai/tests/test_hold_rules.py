import unittest

from services.ai.automation.publish.hold_rules import hold_blank


class HoldBackTest(unittest.TestCase):
    def test_a_post_with_no_details_is_held_and_a_described_one_is_kept(self):
        data = {"bundles": [{"posts": [{"postName": "Assistant", "vacancies": None},
                                       {"postName": "Coordinator", "vacancies": 1}]}]}
        self.assertEqual(hold_blank(data), ["Assistant: no details found"])
        self.assertEqual([p["postName"] for p in data["bundles"][0]["posts"]], ["Coordinator"])


if __name__ == "__main__":
    unittest.main()
