"""Reads the search titles already on the site. The job list omits them, so each job is fetched."""

import concurrent.futures
import json


def live_titles(get, site):
    listed, page = [], 1
    while page <= 20:
        rows = json.load(get(f"{site}/api/jobs?limit=100&page={page}"))["data"]
        if not rows:
            break
        listed += rows
        page += 1

    # A single job comes without its organization, so that is taken from the list.
    def one(row):
        job = json.load(get(f"{site}/api/jobs/{row['id']}"))
        job = job.get("data", job)
        return str(job.get("seoTitle") or "").lower(), (str(row.get("postName")).lower(), str(row.get("organization")).lower())

    with concurrent.futures.ThreadPoolExecutor(6) as pool:
        return {title: owner for title, owner in pool.map(one, listed) if title}
