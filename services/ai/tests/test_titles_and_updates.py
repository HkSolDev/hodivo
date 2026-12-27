import unittest

from services.ai.automation.publish.same_notice import distinct_names, saved_name
from services.ai.automation.publish.titles import distinct_titles
from services.ai.automation.updates.dedupe import new_only


def post(name, **extra):
    return {"postName": name, "organization": "ICMR-NITHR", "seoTitle": "ICMR NITHR Scientist Recruitment", **extra}


class TitlesTest(unittest.TestCase):
    def test_a_repeated_title_gets_the_project_and_stays_within_the_limit(self):
        second = post("Scientist 2", reviewedDetails={"display_title": "Scientist – Viral Research Laboratory, ICMR"})
        posts = [post("Scientist 1"), second]
        distinct_titles(posts, {})
        self.assertNotEqual(posts[0]["seoTitle"], posts[1]["seoTitle"])
        self.assertIn("Viral Research", posts[1]["seoTitle"])
        self.assertLessEqual(len(posts[1]["seoTitle"]), 60)

    def test_a_job_keeps_its_own_live_title(self):
        posts = [post("Scientist 1", applicationLastDate="2027-01-06")]
        distinct_titles(posts, {"icmr nithr scientist recruitment": ("scientist 1", "icmr-nithr")})
        self.assertEqual(posts[0]["seoTitle"], "ICMR NITHR Scientist Recruitment")

    def test_a_missing_title_is_filled(self):
        posts = [{"postName": "Driver", "organization": "AIIMS"}]
        distinct_titles(posts, {})
        self.assertEqual(posts[0]["seoTitle"], "Driver – AIIMS")


class SameNoticeTest(unittest.TestCase):
    def test_the_saved_recruiter_name_is_reused_for_a_known_pdf(self):
        bundle = {"source": {"name": "NITHR (ICMR)", "notificationPdfUrl": "https://x/a.pdf"}}
        saved_name(bundle, [{"source": {"name": "ICMR NITHR", "notificationPdfUrl": "https://x/a.pdf"}}])
        self.assertEqual(bundle["source"]["name"], "ICMR NITHR")

    def test_a_name_used_in_two_projects_gets_the_project(self):
        posts = [{"postName": "Technician, Post-0%d" % n, "reviewedDetails": {"display_title": f"Technician – {p}, ICMR"}}
                 for n, p in ((2, "EMRS"), (1, "AES"))]
        distinct_names(posts)
        self.assertEqual([p["postName"] for p in posts], ["Technician", "Technician – AES"])


    def test_names_differing_only_in_brackets_move_the_difference_outside(self):
        posts = [{"postName": "Scientist (Medical)"}, {"postName": "Scientist (Non-Medical)"}]
        distinct_names(posts)
        self.assertEqual([p["postName"] for p in posts], ["Scientist (Medical)", "Scientist – Non-Medical"])


class UpdatesTest(unittest.TestCase):
    def test_the_same_event_under_a_new_slug_is_dropped(self):
        live = {"recruitment": {"identityKey": "ibps-2026"}, "kind": "RESULT", "officialPublishedAt": "2026-12-23T00:00:00Z"}
        again = {**live, "slug": "another-name", "officialPublishedAt": "2026-12-23"}
        later = {**live, "officialPublishedAt": "2026-12-27"}
        self.assertEqual(new_only([again, later], [live]), [later])


if __name__ == "__main__":
    unittest.main()
