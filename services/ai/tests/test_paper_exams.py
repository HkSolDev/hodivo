import unittest
from unittest import mock

from services.ai.automation.extras import run


class PaperSearchTest(unittest.TestCase):
    def test_each_exam_is_searched_and_filled_only_with_its_own_papers(self):
        facts = [{"examKey": "uk-police-si"}, {"examKey": "uk-fireman"}, {"examKey": "uk-police-si"}, {"examKey": None}]

        def search(step, prompt, retry, check, group, *rest):
            return [{"examKey": group[0]["examKey"], "posts": len(group)}]

        with mock.patch.object(run, "search", side_effect=search):
            rows = run.paper_rows("2026-12-27", facts, [], [], float("inf"))
        self.assertEqual(rows, [{"examKey": "uk-police-si", "posts": 2}, {"examKey": "uk-fireman", "posts": 1}])


if __name__ == "__main__":
    unittest.main()
