"""One cycle: national jobs, then the next few states, remembering where it stopped."""
# python3 services/ai/automation/rotate.py --prompts <Prompts.md> [--publish]
import argparse
import concurrent.futures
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


def read_retry():
    try:
        return [s for s in json.loads(CURSOR.read_text())["retry"] if s in STATES]
    except (OSError, ValueError, KeyError, TypeError):
        return []


def run_one(target, args):
    command = [sys.executable, str(ROOT / "services/ai/automation/run.py"), "--state", target,
               "--prompts", args.prompts, "--today", datetime.date.today().isoformat()]
    if args.publish:
        command.append("--publish")
    command.append("--no-updates")
    if args.parallel == 1:
        return subprocess.run(command, cwd=ROOT).returncode == 0
    # Held back until the area finishes, so two areas do not mix their lines in the log.
    done = subprocess.run(command, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace")
    print(f"=== output for {target}\n{done.stdout}", flush=True)
    return done.returncode == 0


def results(targets, args, run):
    """(target, succeeded) in the order given. National runs alone, so no state can publish its jobs beside it."""
    def one(target):
        print(f"=== {target} ({targets.index(target) + 1} of {len(targets)})", flush=True)
        return run(target, args)

    yield targets[0], one(targets[0])
    with concurrent.futures.ThreadPoolExecutor(getattr(args, "parallel", 1)) as pool:
        yield from zip(targets[1:], pool.map(one, targets[1:]))


def cycle(args, run=run_one):
    position, retry = read_position(), read_retry()
    fresh = next_states(position, args.states)
    targets = [NATIONAL, *(s for s in retry if s not in fresh), *fresh]
    failed, again, done = [], [], 0
    for number, (target, succeeded) in enumerate(results(targets, args, run)):
        if not succeeded:
            failed.append(target)
            # One more try only, so a state that always fails cannot grow every cycle.
            if target != NATIONAL and target not in retry:
                again.append(target)
        retry_done = targets[1:number + 1]
        done += target in fresh
        # Saved after each state, so a stopped cycle resumes there; a failing state does not block the rest.
        if number:
            CURSOR.parent.mkdir(exist_ok=True)
            waiting = [s for s in retry if s not in retry_done]
            CURSOR.write_text(json.dumps({"next": (position + done) % len(STATES), "retry": waiting + again}))
    return failed


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--prompts", required=True)
    parser.add_argument("--states", type=int, default=5, choices=range(1, len(STATES) + 1), metavar="1-36")
    parser.add_argument("--publish", action="store_true")
    # Faster, but spends the AI limits faster; stays at 1 until a run shows the jobs are no worse.
    parser.add_argument("--parallel", type=int, default=1, choices=(1, 2))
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
