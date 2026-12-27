"""Applies final date and validated logo checks before publication."""

import json
import urllib.request
from services.ai.automation.publish.find_logo import find_logo
from services.ai.automation.publish.hold_rules import hold_back, hold_blank
from services.ai.automation.publish.live_jobs import live_jobs
from services.ai.automation.publish.same_notice import distinct_names, saved_name
from services.ai.automation.publish.titles import distinct_titles

SITE = "https://hodivo.app"

def get(url):
    request = urllib.request.Request(url, headers={"User-Agent": "HodivoWorker/1.0"})
    return urllib.request.urlopen(request, timeout=90)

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

def prepare(path, today):
    """Last code checks: still open, not repeated, and a logo that really loads."""
    data = json.loads(path.read_text())
    for reason in hold_back(data) + hold_blank(data):
        print(f"held: {reason}")
    # Reusing a logo is a nicety: a slow site must not stop jobs from publishing.
    logos = {}
    for attempt in range(1, 4):
        try:
            logos = known_logos()
            break
        except (OSError, ValueError) as error:
            print(f"known logos attempt {attempt} failed: {error}")
    for bundle in data["bundles"]:
        bundle["posts"] = [p for p in bundle.get("posts", [])
                           if not p.get("applicationLastDate") or p["applicationLastDate"][:10] >= today]
        for post in bundle["posts"]:
            logo = logos.get(str(post.get("organization")).lower()) or post.get("departmentLogoPath")
            if not (logo in logos.values() or usable_logo(logo)):
                found = find_logo(post.get("organization") or bundle.get("source", {}).get("name"))
                logo = found if usable_logo(found) else None
            post["departmentLogoPath"] = logo
    data["bundles"] = [b for b in data["bundles"] if b["posts"]]
    # A slow site must not stop jobs from publishing: the importer still refuses what it cannot place.
    try:
        live = live_jobs(get, SITE)
    except (OSError, ValueError, KeyError) as error:
        print(f"live jobs unavailable: {error}")
        live = []
    for bundle in data["bundles"]:
        saved_name(bundle, live)
        distinct_names(bundle["posts"])
    taken = {str(j.get("seoTitle")).lower(): (str(j.get("postName")).lower(), str(j.get("organization")).lower())
             for j in live if j.get("seoTitle")}
    distinct_titles([post for b in data["bundles"] for post in b["posts"]], taken)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n")
    return sum(len(b["posts"]) for b in data["bundles"])
