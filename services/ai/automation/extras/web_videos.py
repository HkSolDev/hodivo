"""Checks a YouTube link exists. The corporate preparation paths use it."""

import json
import re
from urllib.parse import urlencode
from urllib.request import urlopen

OEMBED = "https://www.youtube.com/oembed?"
VIDEO_ID = re.compile(r"(?:youtube\.com/watch\?(?:[^ ]*&)?v=|youtu\.be/)([A-Za-z0-9_-]{11})")


def lookup(video_id):
    """oEmbed needs no key and no quota, and fails for a video that does not exist."""
    query = urlencode({"url": "https://www.youtube.com/watch?v=" + video_id, "format": "json"})
    try:
        with urlopen(OEMBED + query, timeout=20) as response:
            data = json.load(response)
        return {"videoId": video_id, "title": data["title"], "channel": data["author_name"]}
    except (OSError, ValueError, KeyError):
        return None
