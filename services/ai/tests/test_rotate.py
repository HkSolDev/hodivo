import argparse
import json
import pathlib
import tempfile
import threading
import unittest
from unittest import mock

from services.ai.automation import rotate


class RotationTest(unittest.TestCase):
    def test_every_state_is_reached_and_national_runs_each_cycle(self):
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(rotate, "CURSOR", pathlib.Path(folder) / "c.json"):
            seen = []

            def run(target, _args):
                seen.append(target)
                return target != "Bihar"

            args = argparse.Namespace(states=5)
            failed = [rotate.cycle(args, run) for _ in range(8)]
            self.assertEqual(seen.count(rotate.NATIONAL), 8)
            self.assertEqual(set(seen) - {rotate.NATIONAL}, set(rotate.STATES))
            self.assertEqual(failed[0], ["Bihar"])
            self.assertEqual(json.loads(rotate.CURSOR.read_text())["next"], 40 % len(rotate.STATES))

    def test_a_failed_state_runs_first_next_cycle_and_only_once(self):
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(rotate, "CURSOR", pathlib.Path(folder) / "c.json"):
            seen = []

            def run(target, _args):
                seen.append(target)
                return target != "Bihar"

            args = argparse.Namespace(states=5)
            rotate.cycle(args, run)
            del seen[:]
            rotate.cycle(args, run)
            self.assertEqual(seen[:2], [rotate.NATIONAL, "Bihar"])
            self.assertEqual(json.loads(rotate.CURSOR.read_text()), {"next": 10, "retry": []})

    def test_two_states_run_together_after_national_and_order_is_kept(self):
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(rotate, "CURSOR", pathlib.Path(folder) / "c.json"):
            pair, seen = threading.Barrier(2, timeout=5), []

            def run(target, _args):
                seen.append(target)
                if target != rotate.NATIONAL:
                    pair.wait()
                return target != rotate.STATES[1]

            failed = rotate.cycle(argparse.Namespace(states=4, parallel=2), run)
            self.assertEqual(seen[0], rotate.NATIONAL)
            self.assertEqual(failed, [rotate.STATES[1]])
            self.assertEqual(json.loads(rotate.CURSOR.read_text()), {"next": 4, "retry": [rotate.STATES[1]]})

    def test_a_damaged_cursor_starts_again(self):
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(rotate, "CURSOR", pathlib.Path(folder) / "c.json"):
            rotate.CURSOR.write_text("not json")
            self.assertEqual(rotate.read_position(), 0)


if __name__ == "__main__":
    unittest.main()
