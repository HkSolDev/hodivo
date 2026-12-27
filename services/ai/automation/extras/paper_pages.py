"""Opens the pages that list past papers and collects their PDF links, for a model that cannot open pages."""

from html.parser import HTMLParser
from services.ai.automation.collect.public_fetch import fetch, joined_url, web_url

MAX_PAGES = 8
MAX_LINKS = 300
# The list travels to the model as one command-line argument, which Linux caps at 128 kB.
MAX_CHARS = 80_000


class Anchors(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links, self.open = [], None

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            self.open = [dict(attrs).get("href"), ""]
            self.links.append(self.open)

    def handle_data(self, data):
        if self.open:
            self.open[1] += data

    def handle_endtag(self, tag):
        if tag == "a":
            self.open = None


def pdf_anchors(base, html):
    parser = Anchors()
    parser.feed(html)
    found = []
    for href, text in parser.links:
        url = joined_url(base, href.strip()) if href else None
        parsed = web_url(url)
        if parsed and parsed.scheme == "https" and ".pdf" in (parsed.path + "?" + parsed.query).lower():
            found.append({"url": url, "text": " ".join(text.split())[:120], "page": base})
    return found


def shared(per_page):
    """Takes one link from each page in turn, so a page with hundreds cannot push out the others."""
    links, size = {}, 0
    for depth in range(max(map(len, per_page), default=0)):
        for found in per_page:
            if depth < len(found) and found[depth]["url"] not in links:
                size += sum(map(len, found[depth].values()))
                if len(links) >= MAX_LINKS or size > MAX_CHARS:
                    return list(links.values())
                links[found[depth]["url"]] = found[depth]
    return list(links.values())


def pdf_links(pages):
    per_page = []
    for page in [p for p in pages if isinstance(p, str)][:MAX_PAGES]:
        got = fetch(page)
        if got:
            per_page.append(pdf_anchors(got[0], got[1].decode("utf-8", "replace")))
    return shared(per_page)
