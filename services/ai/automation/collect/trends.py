"""Finds and filters Google Trends topics related to government recruitment."""

import json
import re
import urllib.parse
import urllib.request
from services.ai.automation.collect.site_catalogue import UA

TRENDS_URL = "https://serpapi.com/search.json?engine=google_trends_trending_now&geo=IN&category_id=9&hours=168&api_key={}"
JOB_RE = re.compile(r"\b(job|jobs|vacanc\w*|recruit\w*|bharti|apprentice\w*|intern\w*|ssc|upsc|psc|rrb|ibps|exam\w*|notification|notice|advt|apply|police|constable|teacher|clerk|engineer|nurse|officer|selection|railway|bank|army|navy|airforce|nda|cds|tet|patwari|sarkari|govt|government|result\w*|admit|answer key|cut ?off)\b", re.I)

def fetch_trends(cli):
    if not cli.skey:
        cli.failures.append({"step": "trends", "error": "missing SERPAPI_API_KEY"})
        return []
    try:
        with urllib.request.urlopen(urllib.request.Request(TRENDS_URL.format(urllib.parse.quote(cli.skey)), headers={"User-Agent": UA}), timeout=25) as r:
            d = json.loads(r.read().decode("utf-8", "replace"))
        out = []
        for trend in d.get("trending_searches") or []:
            query = str(trend.get("query") or "")
            breakdown = [str(value) for value in trend.get("trend_breakdown") or []]
            if JOB_RE.search(query + " " + " ".join(breakdown)):
                out.append({"query": query, "search_volume": trend.get("search_volume"), "trend_breakdown": breakdown})
        return out[:15]
    except Exception as error:
        cli.failures.append({"step": "trends", "error": cli.scrub(error)})
        return []
