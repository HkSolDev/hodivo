"""Finds exam updates and, with --publish, sends them. Independent of the job runs."""

import argparse
import datetime
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[4]
API = "https://api.hodivo.app"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--prompts", required=True)
    parser.add_argument("--today", required=True)
    parser.add_argument("--publish", action="store_true")
    args = parser.parse_args()
    out = f"outputs/run-updates-{datetime.datetime.now():%Y%m%d-%H%M%S}-updates.json"
    # check=True: a failed search must not go on to publish a half-written file.
    subprocess.run([sys.executable, "-m", "services.ai.automation.updates.run", "--prompts", args.prompts,
                    "--today", args.today, "--out", out], cwd=ROOT, timeout=7200, check=True)
    if args.publish:
        subprocess.run(["node", "--env-file=.env", "--no-network-family-autoselection",
                        "services/ai/automation/publish/updates_import.mjs", out, API], cwd=ROOT, timeout=3600, check=True)


if __name__ == "__main__":
    main()
