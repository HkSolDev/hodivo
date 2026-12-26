"""Validates study links and removes query parameters before saving them."""

from urllib.error import HTTPError, URLError
from urllib.parse import urlparse, urlunparse
from urllib.request import Request, urlopen
from services.ai.automation.extras.link_checks import https, search_page


def study_link(item):
    url = item.get("url")
    parsed = urlparse(url) if isinstance(url, str) else None
    if not parsed or not https(url) or search_page(url):
        return None
    clean = urlunparse(parsed._replace(query=""))
    try:
        with urlopen(Request(clean, headers={"Range": "bytes=0-0", "User-Agent": "Mozilla/5.0"}), timeout=15) as response:
            final = response.geturl()
            if response.status in (404, 410) or not https(final) or search_page(final):
                return None
            return {**item, "url": urlunparse(urlparse(final)._replace(query=""))}
    except HTTPError as error:
        final = error.geturl()
        return {**item, "url": urlunparse(urlparse(final)._replace(query=""))} if error.code not in (404, 410) and https(final) and not search_page(final) else None
    except (URLError, TimeoutError, OSError):
        return None


def validated_study(rows, facts, dropped):
    resources = []
    for item in rows:
        valid = study_link(item) if isinstance(item, dict) else None
        if valid:
            resources.append({"examKeys": [fact.get("examKey") for fact in facts], **valid})
        else:
            dropped.append({"step": "STUDY", "url": item.get("url") if isinstance(item, dict) else None, "reason": "study URL failed HTTPS/search/status check"})
    return resources
