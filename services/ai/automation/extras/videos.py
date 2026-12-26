"""Finds videos with the YouTube API, so the AI picks from real results instead of recalling links."""

import json
from urllib.parse import urlencode
from urllib.request import urlopen

SEARCH_URL = "https://www.googleapis.com/youtube/v3/search?"
# A search costs 100 of the 10,000 free daily quota units.
MAX_QUERIES = 4


def queries(syllabus, facts):
    role = (facts[0].get("display_title") or facts[0].get("postName") or "") if facts else ""
    subjects = [row.get("subject") for row in syllabus if isinstance(row, dict) and row.get("subject")]
    if not subjects:
        return [f"{role} preparation", f"{role} interview questions"]
    return [f"{subject} for {role}" for subject in subjects[:MAX_QUERIES]]


def candidates(search_queries, key):
    found = {}
    for query in search_queries:
        params = {"part": "snippet", "type": "video", "maxResults": 8, "regionCode": "IN", "q": query[:120], "key": key}
        with urlopen(SEARCH_URL + urlencode(params), timeout=20) as response:
            items = json.loads(response.read().decode()).get("items", [])
        for item in items:
            video_id = item["id"]["videoId"]
            snippet = item["snippet"]
            found.setdefault(video_id, {"videoId": video_id, "title": snippet["title"], "channel": snippet["channelTitle"], "about": snippet["description"][:160]})
    return found


def picked_videos(rows, found, dropped):
    videos = []
    for row in rows:
        video_id = row.get("videoId") if isinstance(row, dict) else None
        video = found.get(video_id) if isinstance(video_id, str) else None
        if not video:
            dropped.append({"step": "VIDEOS", "url": None, "reason": "picked a video that was not in the search results"})
            continue
        url = "https://www.youtube.com/watch?v=" + video["videoId"]
        videos.append({"url": url, "title": video["title"], "channel": video["channel"], "topic": row.get("topic")})
    return videos[:5]
