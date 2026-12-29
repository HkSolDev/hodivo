"""One test per finding of the pre-merge review."""

import unittest
from unittest import mock

from services.ai.automation.collect import confirm_open as c
from services.ai.automation.fill import run as fill
from services.ai.automation.publish.hold_rules import hold_back

EMPTY = {"open_now": None, "last_date": None, "opening_date": None}


class MergeReviewTest(unittest.TestCase):
    def test_a_walk_in_is_recognised_by_how_to_apply_too(self):
        self.assertTrue(c.unconfirmed_walk_in({"name": "Nurse"}, {**EMPTY, "apply_method": "Walk-in"}))
        self.assertTrue(c.unconfirmed_walk_in({"name": "Walk in: Nurse"}, {**EMPTY, "apply_method": None}))
        self.assertFalse(c.unconfirmed_walk_in({"name": "Nurse"}, {**EMPTY, "apply_method": "Online"}))

    def test_a_dispute_under_any_path_still_holds(self):
        for path in ("called_off", "posts[*].called_off", "bundle.called_off", "posts[7].called_off"):
            bundle = {"posts": [{"postName": "Clerk", "called_off": False}, {"postName": "Peon", "called_off": False}]}
            held = fill.drop_held(bundle, [False, False], [False, False], [{"path": path, "mine": True}])
            self.assertIn("Clerk", held, path)

    def test_a_bundle_prefix_names_the_same_field(self):
        bundle = {"posts": [{"called_off": False}, {"called_off": False}]}
        self.assertEqual(fill.bits_of(bundle, "bundle.posts[0].called_off"), ["posts", "0", "called_off"])

    def test_a_retry_only_fills_what_is_missing(self):
        facts = {"open_now": False, "last_date": "2027-01-10", "opening_date": None}
        with mock.patch.object(c, "run", return_value={"open_now": True, "last_date": "2026-12-01"}):
            c.confirm_open({"name": "Clerk"}, facts, "2026-12-29", [])
        self.assertEqual((facts["last_date"], facts["open_now"]), ("2027-01-10", True))

    def test_a_job_queued_before_the_new_flag_keeps_the_old_staff_rule(self):
        data = {"bundles": [{"posts": [{"postName": "A", "reviewedDetails": {"employment_type": "Deputation"}}]},
                            {"posts": [{"postName": "B", "open_to_outsiders": None,
                                        "reviewedDetails": {"employment_type": "Direct or deputation"}}]}]}
        hold_back(data)
        self.assertEqual([p["postName"] for b in data["bundles"] for p in b["posts"]], ["B"])

    def test_the_saved_file_screens_the_same_way_twice(self):
        data = {"bundles": [{"posts": [{"postName": "A", "open_to_outsiders": True,
                                        "reviewedDetails": {"employment_type": "Direct or deputation"}}]}]}
        hold_back(data)
        hold_back(data)
        self.assertEqual(len(data["bundles"][0]["posts"]), 1)

    def test_only_a_walk_in_that_lost_its_date_is_held(self):
        def held(name, date, had):
            bundle = {"posts": [{"postName": name, "applicationLastDate": date}]}
            return [x["postName"] for x in fill.drop_undated_walk_ins(bundle, {"name": name, "facts": {}}, [had])]

        self.assertEqual(held("Walk-in Nurse", None, True), ["Walk-in Nurse"])
        self.assertEqual(held("Walk-in Nurse", None, False), [])
        self.assertEqual(held("Walk-in Nurse", "2027-01-02", True), [])
        self.assertEqual(held("Nurse", None, True), [])

    def test_a_walk_in_whose_date_is_argued_is_held_even_if_fill_had_none(self):
        answers = [{"bundle": {"source": {}, "posts": [{"postName": "Nurse", "applicationLastDate": None, "vacancies": 3}]}},
                   {"differences": [{"path": "posts[0].applicationLastDate", "mine": "2026-12-22"}]}, []]
        item = {"name": "Nurse", "facts": {"apply_method": "Walk-in"}}
        with mock.patch.object(fill, "invoke", side_effect=[(a, "model") for a in answers]):
            bundle, evidence = fill.process(item, "find jobs", "2026-12-29")
        self.assertEqual((bundle["posts"], evidence["held_posts"]), ([], ["Nurse"]))

    def test_retries_stop_when_their_time_is_spent(self):
        with mock.patch.object(c, "run") as model, mock.patch.object(c.time, "monotonic", return_value=1000.0):
            c.confirm_open({"name": "Clerk"}, dict(EMPTY), "2026-12-29", [], deadline=1359.0)
        model.assert_not_called()
