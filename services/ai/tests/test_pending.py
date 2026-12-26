import pathlib
import tempfile
import unittest
from unittest import mock

from services.ai.automation.publish import pending


class PendingTest(unittest.TestCase):
    def test_a_file_is_retried_three_times_and_forgotten_once_published(self):
        with tempfile.TemporaryDirectory() as folder, \
             mock.patch.object(pending, "FILE", pathlib.Path(folder) / "p.json"):
            pending.add("a.json")
            pending.add("b.json")
            self.assertEqual([pending.take() for _ in range(3)], [["a.json", "b.json"]] * 3)
            self.assertEqual(pending.take(), [])
            pending.done("a.json")
            self.assertEqual(list(pending.read()), ["b.json"])


if __name__ == "__main__":
    unittest.main()
