"""Reads every exam update already on the site."""

import urllib.parse

from services.ai.automation.site_api import get_json

API = "https://api.hodivo.app/api/exam-updates"


def published_updates():
    rows, cursor = [], None
    for _ in range(50):
        url = API + ("?cursor=" + urllib.parse.quote(cursor) if cursor else "")
        page = get_json(url)
        rows += page["items"]
        cursor = page.get("nextCursor")
        if not cursor:
            break
    return rows
