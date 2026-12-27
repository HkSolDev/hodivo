"""Reads the search titles already on the site. The job list omits them, so each job is fetched."""

import concurrent.futures
import json


def live_titles(get, site):
    ids, page = [], 1
    while page <= 20:
        rows = json.load(get(f"{site}/api/jobs?limit=100&page={page}"))["data"]
        if not rows:
            break
        ids += [row["id"] for row in rows]
        page += 1

    def one(job_id):
        job = json.load(get(f"{site}/api/jobs/{job_id}"))
        job = job.get("data", job)
        return str(job.get("seoTitle") or "").lower(), (str(job.get("postName")).lower(), str(job.get("organization")).lower())

    with concurrent.futures.ThreadPoolExecutor(6) as pool:
        return {title: owner for title, owner in pool.map(one, ids) if title}
