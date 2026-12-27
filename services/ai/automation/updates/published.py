"""Reads every exam update already on the site."""

import json
import urllib.parse
import urllib.request

API = "https://api.hodivo.app/api/exam-updates"


def published_updates():
    rows, cursor = [], None
    for _ in range(50):
        url = API + ("?cursor=" + urllib.parse.quote(cursor) if cursor else "")
        request = urllib.request.Request(url, headers={"User-Agent": "HodivoWorker/1.0"})
        page = json.load(urllib.request.urlopen(request, timeout=60))
        rows += page["items"]
        cursor = page.get("nextCursor")
        if not cursor:
            break
    return rows
