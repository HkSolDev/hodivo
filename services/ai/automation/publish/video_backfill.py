"""Adds videos later to jobs that were published without them."""

import argparse
import json
import os
import pathlib
import subprocess
import sys
import time
from services.ai.automation.publish import pending

ROOT = pathlib.Path(__file__).resolve().parents[4]
QUEUE = ROOT / "outputs" / "pending-videos.json"
API = "https://api.hodivo.app"
# Each file costs AI time and searches, so a cycle only works through a few.
FILES_PER_CYCLE = 2
# Re-importing an old file would undo corrections made on the site since.
MAX_AGE_SECONDS = 3 * 24 * 3600


def has_videos(bundle):
    return bool((bundle.get("enrichment") or {}).get("youtubeResources"))


def missing(data, today):
    """Bundles still open for applications that have no video."""
    return [b for b in data["bundles"] if not has_videos(b) and any(
        not p.get("applicationLastDate") or p["applicationLastDate"][:10] >= today for p in b.get("posts", []))]


def remember(ready, today=None):
    if missing(json.loads((ROOT / ready).read_text()), today or ""):
        pending.add(ready, QUEUE)


def backfill(ready, today):
    path = ROOT / ready
    if time.time() - path.stat().st_mtime > MAX_AGE_SECONDS:
        return pending.done(ready, QUEUE)
    data = json.loads(path.read_text())
    wanted = missing(data, today)
    if not wanted:
        return pending.done(ready, QUEUE)
    part = path.with_name(path.stem + "-videos.json")
    part.write_text(json.dumps({"bundles": wanted}, ensure_ascii=False, indent=1) + "\n")
    subprocess.run([sys.executable, "-m", "services.ai.automation.extras.run", "--jobs", str(part),
                    "--today", today, "--only", "VIDEOS"], cwd=ROOT, timeout=3600, check=True)
    filled = [b for b in json.loads(part.read_text())["bundles"] if has_videos(b)]
    if not filled:
        return
    part.write_text(json.dumps({"bundles": filled}, ensure_ascii=False, indent=1) + "\n")
    done = subprocess.run(["node", "--env-file=.env", "--import", "tsx", "--no-network-family-autoselection",
                           "scripts/import-researched-jobs.mjs", str(part), "--http", API],
                          cwd=ROOT, timeout=3600, stdout=subprocess.PIPE, text=True)
    print(done.stdout or "", end="", flush=True)
    # A rejected record keeps the file queued: its videos are not on the site.
    if done.returncode:
        return
    # Saved back so the next attempt does not search for these again.
    by_source = {json.dumps(b.get("source"), sort_keys=True) + str([p.get("postName") for p in b["posts"]]): b for b in filled}
    data["bundles"] = [by_source.get(json.dumps(b.get("source"), sort_keys=True) + str([p.get("postName") for p in b["posts"]]), b)
                       for b in data["bundles"]]
    created = path.stat().st_mtime
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n")
    os.utime(path, (created, created))
    if not missing(data, today):
        pending.done(ready, QUEUE)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--today", required=True)
    args = parser.parse_args()
    for ready in pending.take(QUEUE)[:FILES_PER_CYCLE]:
        print(f"== adding videos to {ready}", flush=True)
        try:
            if pending.start(ready, QUEUE):
                backfill(ready, args.today)
        except (OSError, ValueError, KeyError, subprocess.SubprocessError) as error:
            print(f"video backfill failed: {error}")


if __name__ == "__main__":
    main()
