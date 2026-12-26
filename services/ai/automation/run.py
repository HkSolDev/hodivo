"""Runs collection, checking, optional extras and explicitly requested publishing."""
# Why each rule exists: docs/AUTOMATION_DECISIONS.md
# python3 services/ai/automation/run.py --state Rajasthan --prompts <Prompts.md> [--publish]
import argparse
import datetime
import fcntl
import json
import pathlib
import subprocess
import sys
if not __package__:
    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[3]))
from services.ai.automation.publish.logos import prepare

ROOT = pathlib.Path(__file__).resolve().parents[3]

API = "https://api.hodivo.app"

def step(name, cmd):
    print(f"== {name}", flush=True)
    done = subprocess.run(cmd, cwd=ROOT, timeout=3600)
    if done.returncode:
        sys.exit(f"{name} failed, nothing published")

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--state", required=True)
    parser.add_argument("--prompts", required=True)
    parser.add_argument("--today", default=datetime.date.today().isoformat())
    parser.add_argument("--max-items", default="12")
    parser.add_argument("--publish", action="store_true")
    parser.add_argument("--no-updates", action="store_true")
    args = parser.parse_args()

    (ROOT / "outputs").mkdir(exist_ok=True)
    lock = open(ROOT / "outputs" / ".run_jobs.lock", "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        sys.exit("another run is already working")

    stamp = f"{args.state.lower().replace(' ', '-')}-{datetime.datetime.now():%Y%m%d-%H%M}"
    found, ready = f"outputs/run-{stamp}-found.json", f"outputs/run-{stamp}-jobs.json"
    step("collect", [sys.executable, "-m", "services.ai.automation.collect.run", "--state", args.state,
                     "--today", args.today, "--max-items", args.max_items, "--out", found])
    step("fill and check", [sys.executable, "-m", "services.ai.automation.fill.run", "--in", found,
                            "--prompts", args.prompts, "--today", args.today, "--limit", "50", "--out", ready])
    count = prepare(ROOT / ready, args.today)
    new = sum(i.get("status") == "would_publish" for i in json.loads((ROOT / found).read_text())["items"])
    if count:
        # Extras never block a job: a failure here still publishes the job itself.
        extras = subprocess.run([sys.executable, "-m", "services.ai.automation.extras.run", "--jobs", ready,
                                 "--today", args.today], cwd=ROOT, timeout=3600)
        if extras.returncode:
            print("extras failed, continuing with job details only")
    print(f"== {count} posts ready in {ready}")
    if new and not count:
        sys.exit(f"{new} new jobs were found but none is ready: see {ready.replace('.json', '.evidence.json')}")
    # Exam updates stand on their own, after job data is complete. --publish sends them after the jobs they link to.
    updates = None
    if not args.no_updates:
        updates = subprocess.run([sys.executable, "-m", "services.ai.automation.updates.run", "--prompts", args.prompts,
                                  "--today", args.today, "--out", f"outputs/run-{stamp}-updates.json"], cwd=ROOT, timeout=3600)
    if updates and updates.returncode:
        print("exam updates failed; job files are not affected")
    if count and args.publish:
        step("publish", ["node", "--env-file=.env", "--import", "tsx", "--no-network-family-autoselection",
                         "scripts/import-researched-jobs.mjs", ready, "--http", API])
        papers = ready.replace(".json", ".papers.json")
        # Papers are separate records with their own endpoint, sent after their jobs exist.
        if (ROOT / papers).exists() and json.loads((ROOT / papers).read_text())["papers"]:
            step("publish papers", ["node", "--env-file=.env", "--import", "tsx", "--no-network-family-autoselection",
                                    "scripts/import-papers.mjs", papers, "--http", API])
    elif count:
        print("not published (no --publish)")
    found_updates = f"outputs/run-{stamp}-updates.json"
    if args.publish and updates and not updates.returncode:
        step("publish updates", ["node", "--env-file=.env", "--no-network-family-autoselection",
                                 "services/ai/automation/publish/updates_import.mjs", found_updates, API])
    # Last, because books only add to jobs that are already live.
    if count and args.publish:
        books = subprocess.run(["node", "--env-file=.env", "--no-network-family-autoselection",
                                "services/ai/automation/publish/books_import.mjs", ready, API], cwd=ROOT, timeout=3600)
        if books.returncode:
            print("book upload failed; jobs are published")


if __name__ == "__main__":
    main()
