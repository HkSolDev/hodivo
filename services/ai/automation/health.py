"""Sums up a collection run from its log, so a run that quietly got worse is seen."""
# python3 services/ai/automation/health.py [log ...]   (default: the newest run on this server)

import collections
import pathlib
import re
import sys

LOGS = pathlib.Path.home() / "hodivo-logs"


def summary(text):
    areas = len(re.findall(r"^=== .+ \(\d+ of \d+\)$", text, re.M))
    # Both job and paper uploads print this line.
    uploads = re.findall(r"(?:HTTP|Paper) import complete: succeeded=(\d+), failed=(\d+)", text)
    updates = re.findall(r"^found=(\d+) confirmed=(\d+) rejected=\d+ failures=(\d+)", text, re.M)
    failed = re.search(r"^failed: (.+)$", text, re.M)
    return {
        "areas": areas,
        "accepted": sum(int(a) for a, _ in uploads),
        "rejected": sum(int(r) for _, r in uploads),
        "updates_confirmed": sum(int(c) for _, c, _ in updates),
        "update_failures": sum(int(f) for _, _, f in updates),
        "failed_areas": failed.group(1) if failed else "",
        "site_timeouts": len(re.findall(r"(?:live jobs|known logos) unavailable|could not read published", text)),
        "reasons": collections.Counter(re.findall(r"\[FAILED item=\d+\] (\w+)", text)).most_common(3),
    }


def warnings(found):
    checks = (
        (not found["accepted"], "nothing was uploaded"),
        (found["rejected"] * 4 > found["accepted"] + found["rejected"], "more than 1 upload in 4 was rejected"),
        (found["update_failures"], "the exam update search had failures"),
        (found["failed_areas"], f"failed: {found['failed_areas']}"),
        (found["site_timeouts"], "our own site timed out, so a duplicate check may have been skipped"),
    )
    return [message for wrong, message in checks if wrong]


def main():
    paths = [pathlib.Path(p) for p in sys.argv[1:]] or sorted(LOGS.glob("collect-*.log"), key=lambda p: p.stat().st_mtime)[-1:]
    if not paths:
        sys.exit(f"no run logs in {LOGS}")
    for path in paths:
        found = summary(path.read_text(errors="replace"))
        print(path.name)
        for name, value in found.items():
            print(f"  {name}: {value}")
        for message in warnings(found):
            print(f"  WARNING: {message}")


if __name__ == "__main__":
    main()
