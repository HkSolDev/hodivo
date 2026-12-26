"""Models invent links, so each one is checked before it is kept."""

import re
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen


def https(url):
    return isinstance(url, str) and urlparse(url).scheme == "https" and bool(urlparse(url).hostname)


def search_page(url):
    parsed = urlparse(url)
    return bool(re.search(r"/(?:search|s)(?:/|$)|\b(?:q|query|search)=", parsed.path + "?" + parsed.query, re.I))


def pdf(url):
    if not https(url):
        return False
    try:
        with urlopen(Request(url, headers={"Range": "bytes=0-7", "User-Agent": "Mozilla/5.0"}), timeout=15) as response:
            return https(response.geturl()) and response.status in (200, 206) and response.read(8).startswith(b"%PDF-")
    except (HTTPError, URLError, TimeoutError, OSError):
        return False
