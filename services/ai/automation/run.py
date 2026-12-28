"""Runs collection, checking, optional extras and explicitly requested publishing."""
# Why each rule exists: docs/AUTOMATION_DECISIONS.md
# python3 services/ai/automation/run.py --state Rajasthan --prompts <Prompts.md> [--publish]
import argparse
import datetime
import fcntl
import json
import pathlib
import re
import subprocess
import sys
import uuid
if not __package__:
    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[3]))
from services.ai.automation.publish import pending
from services.ai.automation.publish.logos import prepare

ROOT = pathlib.Path(__file__).resolve().parents[3]

API = "https://api.hodivo.app"
# Job files with records the site refused. The reasons are in the run log.
REFUSED = ROOT / "outputs" / "refused-publish.json"

def step(name, cmd):
    print(f"== {name}", flush=True)
    done = subprocess.run(cmd, cwd=ROOT, timeout=3600)
    if done.returncode:
        sys.exit(f"{name} failed, nothing published")

def attempt(name, cmd):
    """Like step, but the run goes on: one rejected record must not strand everything after it."""
    print(f"== {name}", flush=True)
    done = subprocess.run(cmd, cwd=ROOT, timeout=3600, stdout=subprocess.PIPE, text=True)
    print(done.stdout or "", end="", flush=True)
    if done.returncode:
        print(f"{name} had failures")
    # A refusal is not retried, since the same records get the same answer, but it must not go unseen.
    # The command succeeds even when the site refuses some records, so read its count.
    refused = re.search(r"succeeded=\d+,? failed=([1-9]\d*)", done.stdout or "")
    if refused:
        file = next(part for part in cmd if part.endswith(".json"))
        pending.add(file, REFUSED)
        print(f"REFUSED records from {file}; listed in {REFUSED.name} for review", flush=True)
    # The summary line means the server answered every item: its rejections are final.
    return not done.returncode or "import complete:" in (done.stdout or "")


def publish_jobs(ready):
    """Returns False if the upload itself failed, so the file stays queued for a retry."""
    accepted = attempt("publish", ["node", "--env-file=.env", "--import", "tsx", "--no-network-family-autoselection",
                     "scripts/import-researched-jobs.mjs", ready, "--http", API, "--drop-bad-categories"])
    papers = ready.replace(".json", ".papers.json")
    # Papers are separate records with their own endpoint, sent after their jobs exist.
    if (ROOT / papers).exists() and json.loads((ROOT / papers).read_text())["papers"]:
        accepted = attempt("publish papers", ["node", "--env-file=.env", "--import", "tsx", "--no-network-family-autoselection",
                                "scripts/import-papers.mjs", papers, "--http", API]) and accepted
    return accepted


def upload_books(ready):
    try:
        books = subprocess.run(["node", "--env-file=.env", "--no-network-family-autoselection",
                                "services/ai/automation/publish/books_import.mjs", ready, API], cwd=ROOT, timeout=3600)
    except subprocess.TimeoutExpired:
        books = None
    if books is None or books.returncode:
        print("book upload failed; jobs are published")


def retry_pending(today):
    """Publishes job files an earlier run left behind. One failing file does not stop the others."""
    for ready in pending.take():
        print(f"== retrying {ready}", flush=True)
        try:
            if not pending.start(ready):
                continue
            count = prepare(ROOT / ready, today)
            if not count or publish_jobs(ready):
                pending.done(ready)
            if count:
                upload_books(ready)
        except (Exception, SystemExit) as error:
            print(f"retry failed: {error}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--state")
    parser.add_argument("--retry-pending", action="store_true")
    parser.add_argument("--prompts")
    parser.add_argument("--today", default=datetime.date.today().isoformat())
    parser.add_argument("--max-items", default="12")
    parser.add_argument("--publish", action="store_true")
    parser.add_argument("--no-updates", action="store_true")
    args = parser.parse_args()
    if not args.retry_pending and not (args.state and args.prompts):
        parser.error("--state and --prompts are required")

    (ROOT / "outputs").mkdir(exist_ok=True)
    # Retrying takes every waiting file, so it runs alone. Different areas may run side by side, never the same one twice.
    area = "retry" if args.retry_pending else args.state.lower().replace(" ", "-")
    with open(ROOT / "outputs" / ".run_jobs.lock", "w") as every, open(ROOT / "outputs" / f".run_jobs-{area}.lock", "w") as own:
        try:
            fcntl.flock(every, (fcntl.LOCK_EX if args.retry_pending else fcntl.LOCK_SH) | fcntl.LOCK_NB)
            fcntl.flock(own, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            sys.exit("another run is already working")
        run_locked(args)


def run_locked(args):
    if args.retry_pending:
        return retry_pending(args.today)

    stamp = f"{args.state.lower().replace(' ', '-')}-{datetime.datetime.now():%Y%m%d-%H%M%S}-{uuid.uuid4().hex}"
    found, ready = f"outputs/run-{stamp}-found.json", f"outputs/run-{stamp}-jobs.json"
    step("collect", [sys.executable, "-m", "services.ai.automation.collect.run", "--state", args.state,
                     "--today", args.today, "--max-items", args.max_items, "--out", found])
    step("fill and check", [sys.executable, "-m", "services.ai.automation.fill.run", "--in", found,
                            "--prompts", args.prompts, "--today", args.today, "--limit", "50", "--out", ready])
    # Recorded before any later step can fail, so the jobs are not stranded in a file.
    if args.publish:
        pending.add(ready)
    count = prepare(ROOT / ready, args.today)
    new = sum(i.get("status") == "would_publish" for i in json.loads((ROOT / found).read_text())["items"])
    if count:
        # Extras never block a job: a failure here still publishes the job itself.
        try:
            failed = subprocess.run([sys.executable, "-m", "services.ai.automation.extras.run", "--jobs", ready,
                                     "--today", args.today], cwd=ROOT, timeout=10800).returncode
        except subprocess.TimeoutExpired:
            failed = True
        if failed:
            print("extras failed, continuing with job details only")
    print(f"== {count} posts ready in {ready}")
    # Exam updates stand on their own, after job data is complete. --publish sends them after the jobs they link to.
    updates = None
    if not args.no_updates:
        updates = subprocess.run([sys.executable, "-m", "services.ai.automation.updates.run", "--prompts", args.prompts,
                                  "--today", args.today, "--out", f"outputs/run-{stamp}-updates.json"], cwd=ROOT, timeout=3600)
    if updates and updates.returncode:
        print("exam updates failed; job files are not affected")
    accepted = True
    if count and args.publish:
        accepted = publish_jobs(ready)
    elif count:
        print("not published (no --publish)")
    found_updates = f"outputs/run-{stamp}-updates.json"
    if args.publish and updates and not updates.returncode:
        step("publish updates", ["node", "--env-file=.env", "--no-network-family-autoselection",
                                 "services/ai/automation/publish/updates_import.mjs", found_updates, API])
    # Cleared before books: a slow book upload must not make published jobs go out again.
    if args.publish and accepted:
        pending.done(ready)
    # Last, because books only add to jobs that are already live.
    if count and args.publish:
        upload_books(ready)
    # Reported at the end: exiting earlier skipped the exam updates, which do not depend on these jobs.
    if new and not count:
        sys.exit(f"{new} new jobs were found but none is ready: see {ready.replace('.json', '.evidence.json')}")
    if not accepted:
        sys.exit(f"upload did not finish; {ready} stays queued for a retry")


if __name__ == "__main__":
    main()
