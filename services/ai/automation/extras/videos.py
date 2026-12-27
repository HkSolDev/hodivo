"""Finds videos with the YouTube API, so the AI picks from real results instead of recalling links."""

import json
import time
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import urlopen
from services.ai.automation.extras.video_cache import cached

API = "https://www.googleapis.com/youtube/v3/"
# By default a project gets 100 search calls a day, so one job may use at most this many.
# https://developers.google.com/youtube/v3/determine_quota_cost
MAX_QUERIES = 8
# https://developers.google.com/youtube/v3/docs/search/list
SEARCH = {"part": "snippet", "type": "video", "maxResults": 15, "regionCode": "IN", "relevanceLanguage": "hi", "safeSearch": "strict", "videoEmbeddable": "true"}


# The only request options the AI may set, with the values the API accepts.
CHOICES = {"relevanceLanguage": ("hi", "en"), "videoDuration": ("any", "medium", "long")}


def queries(written, syllabus):
    asked = written.get("queries") if isinstance(written, dict) else None
    requests = []
    for row in asked or []:
        if isinstance(row, dict) and isinstance(row.get("q"), str) and row["q"].strip():
            options = {name: row[name] for name, allowed in CHOICES.items() if row.get(name) in allowed}
            requests.append({"q": row["q"].strip()[:80], **options})
    fallback = [{"q": f"{row['subject']} lecture"} for row in syllabus if isinstance(row, dict) and row.get("subject")]
    return (requests or fallback)[:MAX_QUERIES]


def get(path, params, key, *, sleep=time.sleep):
    url = API + path + "?" + urlencode({**params, "key": key})
    for delay in (1, 2, 4, None):
        try:
            with urlopen(url, timeout=20) as response:
                return json.loads(response.read().decode()).get("items", [])
        except HTTPError as error:
            if error.code != 429 or delay is None:
                raise
            error.close()
            sleep(delay)


def candidates(search_queries, key, *, sleep=time.sleep, limited=None):
    """Queries the daily limit refused are added to `limited`; the others are still used."""
    found = {}
    limited = [] if limited is None else limited

    def search(query):
        if limited:
            return []
        try:
            return get("search", {**SEARCH, **query}, key, sleep=sleep)
        except HTTPError as error:
            # The daily limit arrives as 429, or as 403 with a quota reason.
            if error.code != 429 and not (error.code == 403 and b"quota" in error.read().lower()):
                raise
            limited.append(query)
            return []

    for query in search_queries:
        for item in cached(query, lambda: search(query)):
            video_id = item["id"]["videoId"]
            snippet = item["snippet"]
            found.setdefault(video_id, {"videoId": video_id, "title": snippet["title"], "channel": snippet["channelTitle"], "about": snippet["description"][:160]})
    ids = list(found)
    # Views and length cost 1 unit per 50 videos and help the AI spot shorts and weak uploads.
    for start in range(0, len(ids), 50):
        for item in get("videos", {"part": "statistics,contentDetails", "id": ",".join(ids[start:start + 50])}, key, sleep=sleep):
            found[item["id"]].update(views=item.get("statistics", {}).get("viewCount"), length=item.get("contentDetails", {}).get("duration"))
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
        videos.append({"url": url, "title": video["title"], "channel": video["channel"],
                       # The job page filters videos by this list.
                       "topics": [row["topic"]] if isinstance(row.get("topic"), str) else []})
    return videos[:MAX_QUERIES]
