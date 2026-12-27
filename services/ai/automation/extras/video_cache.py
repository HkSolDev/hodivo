"""Remembers video searches: jobs share subjects, and searches are the scarce daily quota."""

import json
import os
import pathlib
import tempfile
import threading
import time

FILE = pathlib.Path(__file__).resolve().parents[4] / "outputs" / "video-searches.json"
KEEP_SECONDS = 7 * 24 * 3600
# Two jobs search at once inside one extras run.
LOCK = threading.Lock()


def read():
    try:
        entries = json.loads(FILE.read_text(encoding="utf-8"))
        return {key: row for key, row in entries.items() if time.time() - row["at"] < KEEP_SECONDS}
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return {}


def key_for(query):
    return json.dumps({**query, "q": " ".join(query["q"].lower().split())}, sort_keys=True)


def cached(query, search):
    """Returns the saved items for this query, or runs `search` and saves a non-empty answer."""
    with LOCK:
        entries, key = read(), key_for(query)
        if key in entries:
            return entries[key]["items"]
        items = search()
        if items:
            entries[key] = {"at": time.time(), "items": items}
            FILE.parent.mkdir(exist_ok=True)
            with tempfile.NamedTemporaryFile("w", dir=FILE.parent, delete=False, encoding="utf-8") as temp:
                json.dump(entries, temp, ensure_ascii=False)
            os.replace(temp.name, FILE)
        return items
