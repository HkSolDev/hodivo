import datetime
import pathlib
import tempfile
import unittest
from unittest import mock

from services.ai.automation import run
from services.ai.automation.publish import pending


class PendingTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = pathlib.Path(folder.name)
        self.file = self.root / "outputs" / "p.json"
        patch = mock.patch.object(pending, "FILE", self.file)
        patch.start()
        self.addCleanup(patch.stop)

    def test_a_file_is_retried_three_times_and_forgotten_once_published(self):
        pending.add("a.json")
        pending.add("b.json")
        for attempt in range(3):
            self.assertEqual(pending.take(), ["a.json", "b.json"])
            self.assertEqual(pending.read(), {"a.json": attempt, "b.json": 0})
            self.assertTrue(pending.start("a.json"))
        self.assertEqual(pending.take(), ["b.json"])
        self.assertFalse(pending.start("a.json"))
        pending.done("a.json")
        self.assertEqual(pending.read(), {"b.json": 0})
        self.assertFalse(pending.start("a.json"))

    def test_interrupted_retry_only_charges_the_file_that_started(self):
        pending.add("a.json")
        pending.add("b.json")
        with mock.patch.object(run, "prepare", side_effect=KeyboardInterrupt), self.assertRaises(KeyboardInterrupt):
            run.retry_pending("2026-12-26")
        self.assertEqual(pending.read(), {"a.json": 1, "b.json": 0})

    def test_retry_continues_after_one_file_fails(self):
        pending.add("a.json")
        pending.add("b.json")
        with mock.patch.object(run, "prepare", side_effect=[ValueError("bad file"), 1]), \
                mock.patch.object(run, "publish_jobs") as publish:
            run.retry_pending("2026-12-26")
        publish.assert_called_once_with("b.json")
        self.assertEqual(pending.read(), {"a.json": 1})

    def test_corrupt_file_is_preserved_before_adding_an_entry(self):
        self.file.parent.mkdir()
        for raw in (b"{unfinished", b'{"a.json": "three"}', b'[["a.json", 1]]', b"\xff"):
            with self.subTest(raw=raw):
                self.file.write_bytes(raw)
                pending.add("b.json")
                self.assertIn(raw, [path.read_bytes() for path in self.file.parent.glob("p.json.corrupt-*")])
                self.assertEqual(pending.read(), {"b.json": 0})
        self.assertEqual(len(list(self.file.parent.glob("p.json.corrupt-*"))), 4)

    def test_failed_replace_preserves_the_old_file_and_removes_the_temp_file(self):
        pending.add("a.json")
        with mock.patch.object(pending.os, "replace", side_effect=OSError("replace failed")) as replace:
            with self.assertRaisesRegex(OSError, "replace failed"):
                pending.add("b.json")
        temp, destination = replace.call_args.args
        self.assertEqual((temp.parent, destination), (self.file.parent, self.file))
        self.assertNotEqual(temp, destination)
        self.assertEqual(pending.read(), {"a.json": 0})
        self.assertEqual([p for p in self.file.parent.iterdir() if p.suffix != ".lock"], [self.file])

    def test_runs_in_the_same_second_use_distinct_outputs_and_queue_entries(self):
        def step(name, command):
            if name == "collect":
                (self.root / command[-1]).write_text('{"items": []}')

        argv = ["run.py", "--state", "India", "--prompts", "prompts.md", "--no-updates"]
        now = datetime.datetime(2026, 12, 26, 10, 11, 12)
        with mock.patch.object(run, "ROOT", self.root), mock.patch.object(run, "step", side_effect=step), \
                mock.patch.object(run.datetime, "datetime") as clock, \
                mock.patch.object(run, "prepare", side_effect=[RuntimeError("interrupted publish"), 0]) as prepare:
            clock.now.return_value = now
            with mock.patch.object(run.sys, "argv", argv + ["--publish"]), self.assertRaises(RuntimeError):
                run.main()
            with mock.patch.object(run.sys, "argv", argv):
                run.main()
        first, second = [call.args[0] for call in prepare.call_args_list]
        self.assertNotEqual(first, second)
        for path in (first, second):
            self.assertIn("20261226-101112-", path.name)
        self.assertEqual(pending.read(), {str(first.relative_to(self.root)): 0})


if __name__ == "__main__":
    unittest.main()
