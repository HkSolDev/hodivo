"""Recheck every live job at its source and report the ones that are gone."""

import argparse
import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request

from services.ai.corporate import workday
from services.ai.corporate.feed import USER_AGENT, fetch_board
from services.ai.corporate.pages import download, parse_page
from services.ai.corporate.publish import _request_json, require_local_api
from services.ai.corporate.run import OUTPUT_DIR, load_json_file, write_json_atomic

MISSES_PATH = OUTPUT_DIR / "dead.json"
# A job address on a board with a free feed: the feed is the truth about what is open.
FEED_JOB = (
    ("greenhouse", r"https://(?:job-)?boards(?:\.eu)?\.greenhouse\.io/([\w-]+)/jobs/"),
    ("lever", r"https://jobs\.lever\.co/([\w-]+)/"),
    ("ashby", r"https://jobs\.ashbyhq\.com/([\w.-]+)/"),
    ("workable", r"https://apply\.workable\.com/([\w-]+)/j/"),
)
CLOSED_WORDS = re.compile(r"no longer (accepting applications|available|open)|position (has been|is) (filled|closed)|"
                          r"job (has expired|is closed)|posting has closed", re.I)


def live_jobs(api):
    """(slug, apply URL) for every job the site currently shows."""
    page, pages = 1, 1
    while page <= pages:
        listed = _request_json(f"{api}/api/corporate/jobs?page={page}", "")
        pages = listed["pagination"]["totalPages"]
        for card in listed["data"]:
            for place in card["places"]:
                detail = _request_json(f"{api}/api/corporate/jobs/{place['slug']}", "")
                yield place["slug"], detail["job"]["applyUrl"]
        page += 1


def job_part(url):
    """The job's own ID: the board host and query string may differ for one job."""
    path = re.sub(r"/(apply|application)$", "", urllib.parse.urlsplit(url).path.rstrip("/"))
    return path.rsplit("/", 1)[-1]


def is_gone(url, boards, read_board=fetch_board, fetch=download):
    """True or False when the source says so; None when it could not be asked."""
    if workday.JOB_URL.match(url):
        return workday.gone(url)  # the page itself answers 200 for a closed job
    try:
        for source, pattern in FEED_JOB:
            match = re.match(pattern, url)
            if match:
                key = (source, match[1])
                if key not in boards:
                    try:
                        boards[key] = {job_part(p["url"]) for p in read_board({"source": source, "board": match[1]})}
                    except Exception:
                        boards[key] = None
                # A board that answers with no jobs has closed them all. A board
                # that fails says nothing about one job, so its page is asked.
                if boards[key] is not None:
                    return job_part(url) not in boards[key]
        host = (urllib.parse.urlsplit(url).hostname or "").removeprefix("www.")
        html, final = fetch(url, [host])
        last = job_part(url).removesuffix(".html")
        depth = lambda address: len([part for part in urllib.parse.urlsplit(address).path.split("/") if part])
        # A renamed job keeps its depth; a closed one is sent up to the list.
        if last and last not in final and depth(final) < depth(url):
            return True  # sent back to the careers list
        return bool(CLOSED_WORDS.search(parse_page(html, final, [host])[0]))
    except urllib.error.HTTPError as err:
        return True if err.code in (404, 410) else None
    except Exception:
        return None


def confirmed_gone(results, misses):
    """Slugs gone on two checks in a row, and the miss list to keep."""
    kept, gone = {}, []
    for slug, result in results:
        if result is True:
            kept[slug] = misses.get(slug, 0) + 1
            if kept[slug] >= 2:
                gone.append(slug)
        elif result is None and slug in misses:
            kept[slug] = misses[slug]  # no answer is not proof either way
    checked = [r for _, r in results if r is not None]
    # Most jobs vanishing together means something of ours broke: remove and record nothing.
    if len(checked) >= 4 and sum(checked) > len(checked) / 2:
        return [], misses
    return gone, kept


def main(argv=None):
    parser = argparse.ArgumentParser(description="Report live jobs that are gone at their source.")
    parser.add_argument("--publish", action="store_true", help="tell the site to take them down")
    args = parser.parse_args(argv)
    token = os.environ.pop("INGEST_TOKEN", "")
    api = require_local_api()
    boards = {}
    results = [(slug, is_gone(url, boards)) for slug, url in live_jobs(api)]
    gone, misses = confirmed_gone(results, load_json_file(MISSES_PATH, {}))
    print(f"checked {len(results)}: {len(misses)} missing once or more, {len(gone)} gone, "
          f"{sum(r is None for _, r in results)} unreachable")
    if not args.publish:
        return
    write_json_atomic(MISSES_PATH, misses)
    for start in range(0, len(gone), 100):
        reply = _request_json(f"{api}/api/internal/corporate-jobs/gone", token, "POST",
                              {"jobs": [{"slug": slug} for slug in gone[start:start + 100]]})
        for slug, outcome in zip(gone[start:start + 100], reply["results"]):
            print(f"  {outcome['outcome']}: {slug}")


if __name__ == "__main__":
    main()
