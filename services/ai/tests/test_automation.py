"""Offline regression checks for the job automation's core transformations."""

import json
import pathlib
import tempfile
import unittest
from unittest import mock

from services.ai.automation.collect import run, site_catalogue
from services.ai.automation.collect.facts import norm_date, norm_num
from services.ai.automation.extras.papers import slug
from services.ai.automation.fill.clean import clean
from services.ai.automation.extras.papers import validated_papers
from services.ai.automation.fill import run as fill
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

    def test_clean_sets_source_and_importer_supported_shapes(self):
        bundle = {"posts": [{"postName": "Clerk [Advt 2/26]", "seoTitle": "A title", "reviewedDetails": {"fee_rules": {"amount": 500}}}]}
        item = {"facts": {"organisation": "Board"}, "notice_url": "https://board.gov.in/notice"}
        clean(bundle, item)
        self.assertEqual(bundle["source"], {"name": "Board", "url": item["notice_url"], "applyUrl": None,
                                            "officialSiteUrl": None, "notificationPdfUrl": None})
        self.assertEqual(bundle["posts"][0]["postName"], "Clerk")
        self.assertIsNone(bundle["posts"][0]["categoryRelaxationRules"])
        self.assertEqual(bundle["posts"][0]["reviewedDetails"]["fee_rules"], [{"amount": 500}])

    def test_clean_overwrites_reader_links_even_when_apply_is_missing(self):
        wrong = "https://board.gov.in/"
        item = {"notice_url": wrong + "file", "notice_pdf": True, "verified_site": wrong}
        for apply in (None, wrong + "register"):
            bundle = {"source": dict.fromkeys(("url", "notificationPdfUrl", "applyUrl"), wrong),
                      "posts": [{"reviewedDetails": {"apply_url": wrong}}, {}]}
            clean(bundle, {**item, "apply_url": apply})
            source = bundle["source"]
            self.assertEqual(source["url"], item["notice_url"])
            self.assertEqual(source["notificationPdfUrl"], item["notice_url"])
            self.assertEqual(source["officialSiteUrl"], wrong)
            self.assertEqual(source["applyUrl"], apply)
            self.assertEqual([p["reviewedDetails"]["apply_url"] for p in bundle["posts"]], [apply, apply])

    def test_collect_uses_search_facts_without_reading_notices_and_saves_both_flags(self):
        url = "https://board.gov.in/update.pdf"
        lead = {"name": "Officer", "organisation": "Board", "notice_url": url, "qualification": " Graduate ",
                "general_fee": "₹ 1,200", "vacancies": 12, "opening_date": "2026-02-30",
                "apply_url": "https://board.gov.in/register"}
        jobs = [lead, {**lead, "open_now": False}, {**lead, "last_date": "2025-12-31"},
                {**lead, "name": "Walk-in 1 December 2025"}]
        cli = mock.Mock(cost=0.0, failures=[], agy_calls=0)
        cli.agy_json.side_effect = lambda prompt: jobs if "trending topics" in prompt else []
        with tempfile.TemporaryDirectory() as tmp:
            out = pathlib.Path(tmp) / "found.json"
            with mock.patch("sys.argv", ["collect", "--state", "India", "--today", "2026-01-01", "--out", str(out)]), \
                    mock.patch.object(run, "load_env", return_value={}), mock.patch.object(run, "Client", return_value=cli), \
                    mock.patch.object(run, "fetch_trends", return_value=[]), mock.patch.object(run, "fetch_catalogue", return_value=[]), mock.patch.object(run, "confirm_open"), \
                    mock.patch("services.ai.automation.collect.verify_site.fetch",
                               side_effect=lambda link: (link, b"%PDF" if link == url else b"Sign in")), \
                    mock.patch("services.ai.automation.collect.verify_site.invoke",
                               return_value=({"notice_url": url, "apply_url": lead["apply_url"]}, "checker")), mock.patch("builtins.print"):
                run.main()
            item, inactive, expired, walk_in = json.loads(out.read_text())["items"]
        self.assertEqual(item["status"], "would_publish")
        self.assertEqual(item["facts"]["qualification"], "Graduate")
        self.assertEqual(item["facts"]["general_fee"], 1200)
        self.assertEqual(item["facts"]["vacancies"], 12)
        self.assertIsNone(item["facts"]["opening_date"])
        self.assertIsNone(item["facts"]["open_now"])
        self.assertIs(inactive["facts"]["open_now"], False)
        self.assertEqual(inactive["status"], "hold")
        self.assertEqual(expired["status"], "closed")
        self.assertEqual((walk_in["status"], walk_in["reason"]), ("hold", "open_not_confirmed"))
        cli.gemini_json.assert_not_called()
        cli.muse_json.assert_not_called()
        for role in ("notice", "apply"):
            self.assertEqual(item[role + "_url"], lead[role + "_url"])
            self.assertIs(item[role + "_verified"], True)

    def test_collect_checks_every_new_job_and_holds_missing_notices(self):
        jobs = [{"name": name, "organisation": "Oriental Insurance", "last_date": "2025-01-01"}
                for name in ("Duplicate", "Officer", "Clerk", "Tutor", "Nurse")]
        cli = mock.Mock(cost=0.0, failures=[], agy_calls=0)
        cli.agy_json.side_effect = lambda prompt: jobs if "trending topics" in prompt else []
        cli.muse_json.return_value = {"same_slug": "dup"}
        with tempfile.TemporaryDirectory() as tmp:
            out = pathlib.Path(tmp) / "jobs.json"
            with mock.patch("sys.argv", ["collect", "--state", "India", "--today", "2026-01-01", "--out", str(out)]), \
                    mock.patch.object(run, "load_env", return_value={}), mock.patch.object(run, "Client", return_value=cli), \
                    mock.patch.object(run, "fetch_trends", return_value=[]), mock.patch.object(run, "fetch_catalogue", return_value=[]), mock.patch.object(run, "confirm_open"), \
                    mock.patch.object(run, "pick_candidates", side_effect=lambda lead, _: [{"slug": "dup"}] if lead == jobs[0] else []), \
                    mock.patch("builtins.print"):
                run.main()
            items = json.loads(out.read_text())["items"]
        self.assertEqual(items[0]["status"], "already_on_site")
        self.assertEqual(cli.agy_json.call_count, 6)
        self.assertEqual([(i["status"], i["reason"], i["apply_url"]) for i in items[1:]],
                         [("hold", "no_verified_notice", None)] * 4)

    def test_catalogue_does_not_trust_an_application_portal(self):
        rows = [{"id": 1, "source": {"officialSiteUrl": "https://company.org", "applyUrl": None}},
                {"id": 2, "source": {"applyUrl": "https://portal.org/apply"}}]
        with mock.patch.object(site_catalogue, "get_json", return_value={"data": rows}), \
                mock.patch.object(site_catalogue, "KNOWN_HOSTS", set()):
            self.assertEqual(site_catalogue.fetch_catalogue(), rows)
            self.assertEqual(site_catalogue.KNOWN_HOSTS, {"company.org"})

    def test_hold_rules_drop_duplicate_ads_and_serving_staff_posts(self):
        data = {"bundles": [
            {"posts": [{"postName": "A", "reviewedDetails": {"advertisement_number": "AD 1"}}]},
            {"posts": [
                {"postName": "B", "reviewedDetails": {"advertisement_number": "AD 1"}},
            ]},
            {"posts": [{"postName": "C", "open_to_outsiders": False}]},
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

    def test_the_models_decide_whether_a_post_is_called_off(self):
        def published(collected, checked=None, settled=None):
            post = {"postName": "Clerk", "called_off": collected, "reviewedDetails": {}}
            answers = [{"bundle": {"source": {}, "posts": [post]}},
                       {"differences": [] if checked is None else [{"path": "posts[0].called_off", "mine": checked}]},
                       [] if settled is None else [{"path": "posts.0.called_off", "value": settled}]]
            with mock.patch.object(fill, "invoke", side_effect=[(a, "model") for a in answers]):
                bundle, evidence = fill.process({"name": "Clerk"}, "find jobs", "2026-12-29")
            self.assertTrue(all("called_off" not in x for x in bundle["posts"]))
            return bool(bundle["posts"])

        self.assertTrue(published(False))
        self.assertTrue(published(None))
        self.assertFalse(published(True))
        self.assertFalse(published(False, checked=True))
        self.assertFalse(published(False, checked=True, settled=True))
        self.assertTrue(published(False, checked=True, settled=False))
        self.assertFalse(published(True, checked=False))
        self.assertTrue(published(True, checked=False, settled=False))

    def test_an_unsettled_staff_only_answer_holds_the_post(self):
        def kept(collected, checked):
            post = {"postName": "Clerk", "open_to_outsiders": collected, "reviewedDetails": {}}
            answers = [{"bundle": {"source": {}, "posts": [post]}},
                       {"differences": [{"path": "posts[0].open_to_outsiders", "mine": checked}]}, []]
            with mock.patch.object(fill, "invoke", side_effect=[(a, "model") for a in answers]):
                bundle, _ = fill.process({"name": "Clerk"}, "find jobs", "2026-12-29")
            return len(hold_back({"bundles": [bundle]}) if bundle["posts"] else []) == 0 and bool(bundle["posts"])

        self.assertFalse(kept(False, True))
        self.assertFalse(kept(True, False))
        self.assertFalse(kept(None, False))

    def test_only_the_cancelled_one_of_two_alike_posts_is_held(self):
        bundle = {"posts": [{"postName": "Clerk", "called_off": True}, {"postName": "Clerk", "called_off": False}]}
        self.assertEqual(fill.drop_held(bundle, [True, False], [], []), ["Clerk"])
        self.assertEqual(len(bundle["posts"]), 1)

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
