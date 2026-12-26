"""Collect -> fill and check -> syllabus, papers, videos -> publish once. Publishes only with --publish.
Why each rule exists: docs/AUTOMATION_DECISIONS.md

python3 services/ai/run_jobs.py --state Rajasthan --prompts <Prompts.md> [--publish]
"""
import argparse, datetime, fcntl, json, pathlib, re, subprocess, sys, urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[2]
SITE = "https://hodivo.app"
API = "https://api.hodivo.app"


def step(name, cmd):
    print(f"== {name}", flush=True)
    done = subprocess.run(cmd, cwd=ROOT, timeout=3600)
    if done.returncode:
        sys.exit(f"{name} failed, nothing published")


def get(url):
    request = urllib.request.Request(url, headers={"User-Agent": "HodivoWorker/1.0"})
    return urllib.request.urlopen(request, timeout=30)


def known_logos():
    logos, page = {}, 1
    while page <= 20:
        rows = json.load(get(f"{SITE}/api/jobs?limit=100&page={page}"))["data"]
        if not rows:
            break
        for row in rows:
            if row.get("departmentLogoPath") and row.get("organization"):
                logos[row["organization"].lower()] = row["departmentLogoPath"]
        page += 1
    return logos


def usable_logo(url):
    if not str(url).startswith("https://upload.wikimedia.org/"):
        return False
    try:
        return get(url).headers.get_content_type().startswith("image/")
    except OSError:
        return False


def hold_back(data):
    """One bundle is one recruitment: drop a repeated one, and posts only serving staff can take."""
    seen, held, kept = set(), [], []
    for bundle in data["bundles"]:
        posts = bundle.get("posts", [])
        reviewed = [p.get("reviewedDetails") or {} for p in posts]
        numbers = {re.sub(r"\W", "", str(r.get("advertisement_number"))).lower()
                   for r in reviewed if r.get("advertisement_number")}
        if numbers & seen:
            held += [f"{p['postName']}: same advertisement twice" for p in posts]
            continue
        seen |= numbers
        open_to_all = [p for p, r in zip(posts, reviewed)
                       if not re.search(r"deputation|absorption", str(r.get("employment_type")), re.I)]
        held += [f"{p['postName']}: serving government staff only" for p in posts if p not in open_to_all]
        kept.append({**bundle, "posts": open_to_all})
    data["bundles"] = kept
    return held


def prepare(path, today):
    """Last code checks: still open, not repeated, and a logo that really loads."""
    data = json.loads(path.read_text())
    for reason in hold_back(data):
        print(f"held: {reason}")
    logos = known_logos()
    for bundle in data["bundles"]:
        bundle["posts"] = [p for p in bundle.get("posts", [])
                           if not p.get("applicationLastDate") or p["applicationLastDate"][:10] >= today]
        for post in bundle["posts"]:
            logo = logos.get(str(post.get("organization")).lower()) or post.get("departmentLogoPath")
            post["departmentLogoPath"] = logo if logo in logos.values() or usable_logo(logo) else None
    data["bundles"] = [b for b in data["bundles"] if b["posts"]]
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n")
    return sum(len(b["posts"]) for b in data["bundles"])


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--state", required=True)
    parser.add_argument("--prompts", required=True)
    parser.add_argument("--today", default=datetime.date.today().isoformat())
    parser.add_argument("--max-items", default="12")
    parser.add_argument("--publish", action="store_true")
    args = parser.parse_args()

    (ROOT / "outputs").mkdir(exist_ok=True)
    lock = open(ROOT / "outputs" / ".run_jobs.lock", "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        sys.exit("another run is already working")

    stamp = f"{args.state.lower().replace(' ', '-')}-{datetime.datetime.now():%Y%m%d-%H%M}"
    found, ready = f"outputs/run-{stamp}-found.json", f"outputs/run-{stamp}-jobs.json"
    step("collect", [sys.executable, "services/ai/collect_trial.py", "--state", args.state,
                     "--today", args.today, "--max-items", args.max_items, "--out", found])
    step("fill and check", [sys.executable, "services/ai/enrich_jobs.py", "--in", found,
                            "--prompts", args.prompts, "--today", args.today, "--limit", "50", "--out", ready])
    count = prepare(ROOT / ready, args.today)
    new = sum(i.get("status") == "would_publish" for i in json.loads((ROOT / found).read_text())["items"])
    if new and not count:
        sys.exit(f"{new} new jobs were found but none is ready: see {ready.replace('.json', '.evidence.json')}")
    if count:
        # Extras never block a job: a failure here still publishes the job itself.
        extras = subprocess.run([sys.executable, "services/ai/add_resources.py", "--jobs", ready,
                                 "--today", args.today], cwd=ROOT, timeout=3600)
        if extras.returncode:
            print("extras failed, continuing with job details only")
    print(f"== {count} posts ready in {ready}")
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


if __name__ == "__main__":
    main()
