import unittest
from unittest import mock

from services.ai.automation.collect import confirm_open as c


class ConfirmOpenTest(unittest.TestCase):
    def retry(self, *answers, facts=None):
        facts = facts or {"open_now": None, "last_date": None, "opening_date": None}
        with mock.patch.object(c, "invoke", side_effect=[a if isinstance(a, Exception) else (a, "m") for a in answers]) as model:
            c.confirm_open({"name": "Clerk"}, facts, "2026-12-29", [])
        return facts, model.call_count

    def test_the_first_answer_stops_the_retries(self):
        self.assertEqual(self.retry({"open_now": True})[1], 1)
        self.assertEqual(self.retry({"open_now": False})[1], 1)
        facts, calls = self.retry({"last_date": "2027-01-10"})
        self.assertEqual((facts["last_date"], calls), ("2027-01-10", 1))

    def test_silence_is_retried_twice_and_no_more(self):
        empty = {"open_now": None, "last_date": None}
        facts, calls = self.retry(empty, RuntimeError("down"))
        self.assertEqual((facts["open_now"], facts["last_date"], calls), (None, None, 2))

    def test_an_earlier_fact_is_not_erased(self):
        facts, _ = self.retry({}, {"last_date": "soon"}, facts={"open_now": False, "last_date": None, "opening_date": None})
        self.assertIs(facts["open_now"], False)
