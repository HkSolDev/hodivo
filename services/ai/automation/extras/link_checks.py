"""Models invent links, so each one is checked before it is kept."""

import re
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import HTTPRedirectHandler, Request, build_opener

from services.ai.automation.collect.public_fetch import public_addresses, web_url


def https(url):
    return isinstance(url, str) and urlparse(url).scheme == "https" and bool(urlparse(url).hostname)


def search_page(url):
    parsed = urlparse(url)
    return bool(re.search(r"/(?:search|s)(?:/|$)|\b(?:q|query|search)=", parsed.path + "?" + parsed.query, re.I))


def public(url):
    """A link a model found on a stranger's page must not reach this server's own network."""
    parsed = web_url(url)
    return bool(parsed and public_addresses(parsed.hostname, parsed.port or 443))


class PublicRedirects(HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, msg, headers, newurl):
        return super().redirect_request(request, fp, code, msg, headers, newurl) if public(newurl) else None


urlopen = build_opener(PublicRedirects).open


def pdf(url):
    if not https(url) or not public(url):
        return False
    try:
        with urlopen(Request(url, headers={"Range": "bytes=0-7", "User-Agent": "Mozilla/5.0"}), timeout=15) as response:
            return https(response.geturl()) and response.status in (200, 206) and response.read(8).startswith(b"%PDF-")
    except (HTTPError, URLError, TimeoutError, OSError):
        return False
