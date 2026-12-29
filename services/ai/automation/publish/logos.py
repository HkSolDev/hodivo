"""Applies final date and validated logo checks before publication."""

import json
from services.ai.automation.collect.public_fetch import fetch
from services.ai.automation.publish.find_logo import find_logo
from services.ai.automation.publish.hold_rules import hold_back, hold_blank
from services.ai.automation.publish.live_jobs import live_jobs
from services.ai.automation.publish.same_notice import distinct_names, saved_name
from services.ai.automation.publish.titles import distinct_titles
from services.ai.automation.site_api import get_json

SITE = "https://hodivo.app"

def known_logos():
    logos, page = {}, 1
    while page <= 20:
        rows = get_json(f"{SITE}/api/jobs?limit=100&page={page}")["data"]
        if not rows:
            break
        for row in rows:
            if row.get("departmentLogoPath") and row.get("organization"):
                logos[row["organization"].lower()] = row["departmentLogoPath"]
        page += 1
    return logos

IMAGE_STARTS = (b"\x89PNG", b"\xff\xd8\xff", b"GIF8")


# Error pages are often XML, and RIFF also holds sound and video.
def picture(body):
    head = body.lstrip()[:1000]
    return (head.startswith(IMAGE_STARTS) or (head.startswith(b"RIFF") and head[8:12] == b"WEBP")
            or head.startswith(b"<svg") or (head.startswith(b"<?xml") and b"<svg" in head))


def usable_logo(url):
    if not isinstance(url, str) or not url.startswith("https://"):
        return False
    # The address comes from a model reading web pages: fetch only public hosts, and check the bytes are a picture.
    got = fetch(url)
    return bool(got and got[0].startswith("https://") and picture(got[1]))

def prepare(path, today):
    """Last code checks: still open, not repeated, and a logo that really loads."""
    data = json.loads(path.read_text())
    for bundle in data["bundles"]:
        bundle["posts"] = [p for p in bundle.get("posts", [])
                           if not p.get("applicationLastDate") or p["applicationLastDate"][:10] >= today]
    # Blank and expired posts go first, so they cannot count as the copy already seen.
    held = hold_blank(data)
    data["bundles"] = [b for b in data["bundles"] if b["posts"]]
    for reason in held + hold_back(data):
        print(f"held: {reason}")
    # Reusing a logo is a nicety: a slow site must not stop jobs from publishing.
    logos = {}
    try:
        logos = known_logos()
    except (OSError, ValueError) as error:
        print(f"known logos unavailable: {error}")
    # One search for each recruiter, however many posts it has.
    searched = {}
    for bundle in data["bundles"]:
        for post in bundle["posts"]:
            logo = logos.get(str(post.get("organization")).lower()) or post.get("departmentLogoPath")
            if not (logo in logos.values() or usable_logo(logo)):
                name = post.get("organization") or bundle.get("source", {}).get("name")
                if name not in searched:
                    found = find_logo(name)
                    searched[name] = found if usable_logo(found) else None
                logo = searched[name]
            post["departmentLogoPath"] = logo
    data["bundles"] = [b for b in data["bundles"] if b["posts"]]
    # A slow site must not stop jobs from publishing: the importer still refuses what it cannot place.
    try:
        live = live_jobs(SITE)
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
