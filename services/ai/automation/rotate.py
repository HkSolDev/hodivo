"""One cycle: national jobs, then the next few states, remembering where it stopped."""
# python3 services/ai/automation/rotate.py --prompts <Prompts.md> [--publish]
import argparse
import datetime
import fcntl
import json
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[3]
CURSOR = ROOT / "outputs" / "rotation.json"
NATIONAL = "India"
STATES = (
    "Rajasthan", "Uttar Pradesh", "Bihar", "Madhya Pradesh", "Delhi", "Haryana", "Maharashtra", "West Bengal",
    "Tamil Nadu", "Karnataka", "Gujarat", "Punjab", "Odisha", "Jharkhand", "Chhattisgarh", "Uttarakhand",
    "Himachal Pradesh", "Assam", "Telangana", "Andhra Pradesh", "Kerala", "Jammu and Kashmir", "Goa", "Tripura",
    "Meghalaya", "Manipur", "Mizoram", "Nagaland", "Arunachal Pradesh", "Sikkim", "Chandigarh", "Puducherry",
    "Ladakh", "Andaman and Nicobar Islands", "Dadra and Nagar Haveli and Daman and Diu", "Lakshadweep",
)


def next_states(position, count):
    return [STATES[(position + step) % len(STATES)] for step in range(count)]


# A damaged cursor restarts the rotation: repeating a state is harmless, a crash would stop every later cycle.
def read_position():
    try:
        return int(json.loads(CURSOR.read_text())["next"]) % len(STATES)
    except (OSError, ValueError, KeyError, TypeError):
        return 0


def run_one(target, args):
    command = [sys.executable, str(ROOT / "services/ai/automation/run.py"), "--state", target,
               "--prompts", args.prompts, "--today", datetime.date.today().isoformat()]
    if args.publish:
        command.append("--publish")
    command.append("--no-updates")
    return subprocess.run(command, cwd=ROOT).returncode == 0


def cycle(args, run=run_one):
    position = read_position()
    targets = [NATIONAL, *next_states(position, args.states)]
    failed = []
    for number, target in enumerate(targets):
        print(f"=== {target} ({number + 1} of {len(targets)})", flush=True)
        if not run(target, args):
            failed.append(target)
        # Saved after each state, so a stopped cycle resumes there; a failing state does not block the rest.
        if number:
            CURSOR.parent.mkdir(exist_ok=True)
            CURSOR.write_text(json.dumps({"next": (position + number) % len(STATES)}))
    return failed


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--prompts", required=True)
    parser.add_argument("--states", type=int, default=5, choices=range(1, len(STATES) + 1), metavar="1-36")
    parser.add_argument("--publish", action="store_true")
    args = parser.parse_args()

    CURSOR.parent.mkdir(exist_ok=True)
    lock = open(ROOT / "outputs" / ".rotate.lock", "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        sys.exit("the last cycle is still working")
    if args.publish:
        # Jobs an earlier cycle prepared but could not publish go out first.
        subprocess.run([sys.executable, str(ROOT / "services/ai/automation/run.py"), "--retry-pending",
                        "--today", datetime.date.today().isoformat()], cwd=ROOT)
    # Results and admit cards are national and need no new job, so they run beside the first area.
    command = [sys.executable, "-m", "services.ai.automation.updates.publish", "--prompts", args.prompts,
               "--today", datetime.date.today().isoformat()]
    updates = subprocess.Popen(command + (["--publish"] if args.publish else []), cwd=ROOT)
    failed = cycle(args)
    if args.publish:
        # After the new jobs, so they get the day's searches first.
        subprocess.run([sys.executable, "-m", "services.ai.automation.publish.video_backfill",
                        "--today", datetime.date.today().isoformat()], cwd=ROOT)
    if updates.wait():
        failed.append("exam updates")
    if failed:
        sys.exit(f"failed: {', '.join(failed)}")


if __name__ == "__main__":
    main()
