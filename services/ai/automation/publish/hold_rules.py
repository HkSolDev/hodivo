"""Applies duplicate advertisement and serving-staff hold rules."""

import re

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
