import json
import unittest
from datetime import date
from pathlib import Path
from urllib.parse import urlparse

FIXTURE_DIR = Path(__file__).parent / "fixtures" / "job_accuracy"
KEYS = {
    "title", "organization", "total_vacancies", "published_date", "last_date",
    "min_age", "max_age", "age_as_of_date", "qualification", "application_fees",
    "location", "official_url",
}
DATE_FIELDS = ("published_date", "last_date", "age_as_of_date")

def compare(expected, actual):
    mismatches = []
    for field in sorted(set(expected) | set(actual)):
        exp, act = expected.get(field), actual.get(field)
        if exp is None:
            if act is not None:
                mismatches.append((field, None, act))
        elif act != exp:
            mismatches.append((field, exp, act))
    return mismatches

def load_fixtures():
    return [json.loads(p.read_text(encoding="utf-8"))
            for p in sorted(FIXTURE_DIR.glob("*.json"))]

class JobAccuracyTests(unittest.TestCase):
    def fixtures(self):
        fixtures = load_fixtures()
        if not fixtures:
            self.skipTest(f"no fixtures found in {FIXTURE_DIR}")
        return fixtures

    def test_every_fixture_has_exact_keys(self):
        for job in self.fixtures():
            self.assertEqual(set(job), KEYS, job.get("title"))

    def test_dates_are_valid(self):
        for job in self.fixtures():
            for field in DATE_FIELDS:
                value = job[field]
                if value is None:
                    continue
                self.assertRegex(value, r"^\d{4}-\d{2}-\d{2}$", field)
                self.assertEqual(date.fromisoformat(value).isoformat(), value)

    def test_official_url_is_https_and_not_hodivo(self):
        for job in self.fixtures():
            url = job["official_url"]
            parsed = urlparse(url)
            host = parsed.hostname or ""
            self.assertEqual(parsed.scheme, "https", url)
            self.assertFalse(host == "hodivo.app" or host.endswith(".hodivo.app"), url)

    def test_compare_finds_wrong_value(self):
        expected = {"title": "A", "total_vacancies": 10, "location": None}
        actual = {"title": "B", "total_vacancies": 10}
        self.assertEqual(compare(expected, actual), [("title", "A", "B")])

    def test_compare_finds_missing_value(self):
        expected = {"title": "A", "total_vacancies": 10, "location": None}
        self.assertEqual(compare(expected, {"title": "A"}), [("total_vacancies", 10, None)])
        self.assertEqual(compare(expected, {"title": "A", "total_vacancies": None}),
                         [("total_vacancies", 10, None)])

    def test_compare_finds_invented_value(self):
        expected = {"title": "A", "total_vacancies": 10, "location": None}
        actual = {"title": "A", "total_vacancies": 10, "location": "India"}
        self.assertEqual(compare(expected, actual), [("location", None, "India")])

    def test_compare_identical_returns_empty(self):
        expected = {"title": "A", "total_vacancies": 10, "location": None}
        self.assertEqual(compare(expected, dict(expected)), [])

if __name__ == "__main__":
    unittest.main()
