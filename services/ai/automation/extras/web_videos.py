"""Fallback when YouTube search is used up: AI finds links, YouTube confirms each one exists."""

import json
import re
from urllib.parse import urlencode
from urllib.request import urlopen
from services.ai.automation.ai_runners import agy, codex, invoke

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


def web_videos(prompt, search_queries, failures):
    ask = prompt + "\nTopics: " + json.dumps([q["q"] for q in search_queries], ensure_ascii=False)
    value, _ = invoke(agy, codex, ask, failures)
    urls = value.get("urls") if isinstance(value, dict) else None
    ids = dict.fromkeys(m.group(1) for url in urls or [] if isinstance(url, str) and (m := VIDEO_ID.search(url)))
    checked = (lookup(video_id) for video_id in list(ids)[:24])
    return {video["videoId"]: video for video in checked if video}
