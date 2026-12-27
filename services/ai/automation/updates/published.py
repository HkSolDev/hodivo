"""Reads every exam update already on the site."""

import json
import urllib.parse
import urllib.request

API = "https://api.hodivo.app/api/exam-updates"


def read(request, attempts=3):
    # From the old server a download sometimes stalls, and without this list a run can publish a notice twice.
    for attempt in range(1, attempts + 1):
        try:
            return json.load(urllib.request.urlopen(request, timeout=60))
        except (OSError, ValueError):
            if attempt == attempts:
                raise


def published_updates():
    rows, cursor = [], None
    for _ in range(50):
        url = API + ("?cursor=" + urllib.parse.quote(cursor) if cursor else "")
        request = urllib.request.Request(url, headers={"User-Agent": "HodivoWorker/1.0"})
        page = read(request)
        rows += page["items"]
        cursor = page.get("nextCursor")
        if not cursor:
            break
    return rows
