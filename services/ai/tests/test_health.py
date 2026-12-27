import unittest

from services.ai.automation import health

LOG = """=== India (1 of 6)
  [FAILED item=2] invalid_vacancy_category: Invalid
HTTP import complete: succeeded=2, failed=3
Paper import complete: succeeded=1, failed=0
found=11 confirmed=6 rejected=5 failures=0
live jobs unavailable: The read operation timed out
failed: India
"""


class HealthTest(unittest.TestCase):
    def test_a_run_is_summed_up_and_its_problems_named(self):
        found = health.summary(LOG)
        self.assertEqual((found["areas"], found["accepted"], found["rejected"], found["updates_confirmed"]), (1, 3, 3, 6))
        self.assertEqual(found["reasons"], [("invalid_vacancy_category", 1)])
        self.assertEqual(len(health.warnings(found)), 3)
        self.assertEqual(health.warnings(health.summary("HTTP import complete: succeeded=5, failed=0\n")), [])


if __name__ == "__main__":
    unittest.main()
