"""Validates YouTube resources with the YouTube oEmbed endpoint."""

import json
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlparse
from urllib.request import urlopen
from services.ai.automation.extras.link_checks import https

# Models invent video and PDF links; only links that really answer are kept.
def youtube(item):
    url = item.get("url")
    host = (urlparse(url).hostname or "").lower() if isinstance(url, str) else ""
    if not https(url) or not (host.endswith(".youtube.com") or host in ("youtube.com", "youtu.be", "www.youtu.be")):
        return None
    api = "https://www.youtube.com/oembed?" + urlencode({"format": "json", "url": url})
    try:
        with urlopen(api, timeout=15) as response:
            if response.status != 200 or not https(response.geturl()):
                return None
            title = json.loads(response.read().decode()).get("title")
        return {"url": url, "title": title, "channel": item.get("channel"), "topic": item.get("topic")} if isinstance(title, str) and title else None
    except (HTTPError, URLError, TimeoutError, OSError, ValueError, AttributeError):
        return None


def validated_videos(rows, dropped):
    videos = []
    for item in rows:
        valid = youtube(item) if isinstance(item, dict) else None
        if valid:
            videos.append(valid)
        else:
            dropped.append({"step": "VIDEOS", "url": item.get("url") if isinstance(item, dict) else None, "reason": "YouTube oEmbed validation failed"})
    return videos
