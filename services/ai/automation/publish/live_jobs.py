"""Reads the jobs already on the site, with the fields the job list leaves out."""

import concurrent.futures

from services.ai.automation.site_api import get_json


def live_jobs(site):
    listed, page = [], 1
    while page <= 20:
        rows = get_json(f"{site}/api/jobs?limit=100&page={page}")["data"]
        if not rows:
            break
        listed += rows
        page += 1

    # A single job comes without its organization, so that is kept from the list.
    def one(row):
        job = get_json(f"{site}/api/jobs/{row['id']}")
        return {**job.get("data", job), "postName": row.get("postName"), "organization": row.get("organization")}

    with concurrent.futures.ThreadPoolExecutor(6) as pool:
        return list(pool.map(one, listed))
