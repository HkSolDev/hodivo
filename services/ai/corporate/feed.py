"""Reads open jobs from a company's Greenhouse public board feed."""

from datetime import date
import html
from html.parser import HTMLParser
import json
import re
import urllib.parse
import urllib.request

USER_AGENT = "job-feed-reader/0.1"
FEED_URL = "https://boards-api.greenhouse.io/v1/boards/{board}/jobs?content=true"
_BLOCK_TAGS = frozenset(
    {"p", "div", "li", "h1", "h2", "h3", "h4", "h5", "h6", "tr", "ul", "ol", "section", "blockquote"}
)
_SKIP_TAGS = frozenset({"script", "style"})
_DATE_RE = re.compile(r"\d{4}-\d{2}-\d{2}")


class _TextExtractor(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self._parts = []
        self._skip = 0

    def handle_starttag(self, tag, attrs):
        if tag in _SKIP_TAGS:
            self._skip += 1
        elif self._skip == 0:
            if tag == "br":
                self._parts.append("\n")
            elif tag == "li":
                self._parts.append("\n- ")
            elif tag in _BLOCK_TAGS:
                self._parts.append("\n")

    def handle_endtag(self, tag):
        if tag in _SKIP_TAGS:
            self._skip = max(0, self._skip - 1)
        elif self._skip == 0 and tag in _BLOCK_TAGS:
            self._parts.append("\n")

    def handle_data(self, data):
        if self._skip == 0:
            self._parts.append(data)

    def text(self):
        lines = [re.sub(r"[ \t\r\f\v\xa0]+", " ", line).strip() for line in "".join(self._parts).splitlines()]
        return "\n".join(line for line in lines if line)


def html_to_text(content):
    """Unescape Greenhouse's HTML-escaped body and strip tags, keeping line breaks."""
    parser = _TextExtractor()
    parser.feed(html.unescape(content or ""))
    parser.close()
    return parser.text()


def _iso_date(value):
    if not isinstance(value, str) or len(value) < 10:
        return None
    day = value[:10]
    if not _DATE_RE.fullmatch(day):
        return None
    try:
        return date.fromisoformat(day).isoformat()
    except ValueError:
        return None


def parse_jobs(data):
    """Convert a Greenhouse JSON payload to postings; raise on malformed or partial feeds."""
    if not isinstance(data, dict) or not isinstance(data.get("jobs"), list):
        raise ValueError("feed payload missing jobs list")
    raw_jobs = data["jobs"]
    meta = data.get("meta")
    if (
        isinstance(meta, dict)
        and isinstance(meta.get("total"), int)
        and not isinstance(meta["total"], bool)
        and len(raw_jobs) != meta["total"]
    ):
        raise RuntimeError(f"partial feed read: got {len(raw_jobs)} of {meta['total']}")

    postings = []
    for item in raw_jobs:
        if not isinstance(item, dict) or not {"id", "title", "absolute_url", "content"}.issubset(item):
            raise ValueError("incomplete job entry in feed")
        job_id, title, url, content = item["id"], item["title"], item["absolute_url"], item["content"]
        if job_id is None or isinstance(job_id, bool) or not isinstance(title, str) or not isinstance(url, str):
            raise ValueError("invalid job entry in feed")
        if content is not None and not isinstance(content, str):
            raise ValueError("invalid job content in feed")
        # Undated jobs are handled in a later slice (remembering a company's first full read).
        posted = _iso_date(item.get("first_published"))
        if posted is None:
            continue
        loc = item.get("location")
        location = loc.get("name") if isinstance(loc, dict) and isinstance(loc.get("name"), str) else ""
        postings.append(
            {
                "employerJobId": str(job_id),
                "employerTitle": title,
                "url": url,
                "location": location,
                "postedDate": posted,
                "updatedAt": str(item.get("updated_at") or ""),
                "text": html_to_text(content or ""),
            }
        )
    return postings


def fetch_board(board, timeout=30):
    """Fetch and parse one Greenhouse board; raise on any failed or partial read."""
    if not isinstance(board, str) or not board.strip():
        raise ValueError("board name is required")
    url = FEED_URL.format(board=urllib.parse.quote(board.strip(), safe=""))
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        if resp.status < 200 or resp.status >= 300:
            raise RuntimeError(f"feed returned HTTP {resp.status}")
        body = resp.read()
    return parse_jobs(json.loads(body.decode("utf-8")))
