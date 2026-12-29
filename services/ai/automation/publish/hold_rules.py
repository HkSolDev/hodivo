"""Applies duplicate advertisement and serving-staff hold rules."""

import re

def plain(text):
    return set(re.findall(r"[a-z0-9]+", str(text or "").lower()))


def advertisement(bundle):
    posts, source = bundle.get("posts", []), bundle.get("source") or {}
    numbers = {re.sub(r"\W", "", str((p.get("reviewedDetails") or {}).get("advertisement_number") or "")).lower() for p in posts}
    recruiter = plain(source.get("name") or next((p.get("organization") for p in posts if p.get("organization")), None))
    return numbers - {"", "none"}, recruiter, source.get("url")


# Recruiters reuse numbers such as "01/2026", so the number alone does not make two notices one.
def same_advertisement(first, second):
    numbers, recruiter, url = first
    other_numbers, other_recruiter, other_url = second
    return bool(numbers & other_numbers) and (recruiter <= other_recruiter or other_recruiter <= recruiter
                                              or bool(url and url == other_url))


def may_apply(post):
    # A job queued before the models answered this has no field at all, so the old word rule still screens it.
    if "open_to_outsiders" not in post:
        kind = (post.get("reviewedDetails") or {}).get("employment_type")
        return not re.search(r"deputation|absorption", str(kind), re.I)
    return str(post.pop("open_to_outsiders")).lower() != "false"


def hold_back(data):
    """One bundle is one recruitment: drop a repeated one, and posts only serving staff can take."""
    seen, held, kept = [], [], []
    for bundle in data["bundles"]:
        posts = bundle.get("posts", [])
        ad = advertisement(bundle)
        if any(same_advertisement(ad, other) for other in seen):
            held += [f"{p['postName']}: same advertisement twice" for p in posts]
            continue
        # The models decide who may apply; only a stated "false" drops a post.
        open_to_all = [p for p in posts if may_apply(p)]
        held += [f"{p['postName']}: serving government staff only" for p in posts if p not in open_to_all]
        # A bundle that publishes nothing must not hide a later copy that would.
        if open_to_all:
            seen.append(ad)
        kept.append({**bundle, "posts": open_to_all})
    data["bundles"] = kept
    return held


# The importer rejects a post with none of these; dropping it here keeps the publish report honest.
# A listing page often yields such blanks for a recruitment already read properly from its notice.
DETAILS = ("vacancies", "applicationLastDate", "educationRequired", "minEducationLevel", "minAge", "maxAge")


def hold_blank(data):
    held = []
    for bundle in data["bundles"]:
        posts = bundle.get("posts", [])
        bundle["posts"] = [p for p in posts if any(p.get(field) not in (None, "") for field in DETAILS)]
        held += [f"{p['postName']}: no details found" for p in posts if p not in bundle["posts"]]
    return held
