"""Reads our own site's public API."""

import json
import urllib.request


def get_json(url, attempts=3):
    # From the old server a download sometimes stalls. Without these answers a run can publish the same thing twice.
    for attempt in range(1, attempts + 1):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": "HodivoWorker/1.0"})
            with urllib.request.urlopen(request, timeout=60) as response:
                return json.loads(response.read().decode("utf-8", "replace"))
        except (OSError, ValueError):
            if attempt == attempts:
                raise
