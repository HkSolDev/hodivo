"""Read one public job board into the collector's common posting format."""

from datetime import date, datetime, timezone
import html
from html.parser import HTMLParser
import json
import re
import time
import urllib.error
import urllib.request

from services.ai.corporate.checks import board_job_url
from services.ai.corporate.publish import _NoRedirectHandler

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


def _job_list(data):
    if not isinstance(data, dict) or not isinstance(data.get("jobs"), list):
        raise ValueError("feed payload missing jobs list")
    rows = data["jobs"]
    meta = data.get("meta")
    total = meta.get("total") if isinstance(meta, dict) else data.get("total")
    if total is not None and type(total) is not int:
        raise ValueError("invalid feed total")
    if total is not None and len(rows) != total:
        raise RuntimeError(f"partial feed read: got {len(rows)} of {total}")
    return rows


def parse_jobs(data):
    """Convert a Greenhouse JSON payload to postings; raise on malformed or partial feeds."""
    postings = []
    for item in _job_list(data):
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


def _token(value):
    # These values become host labels or path segments in requests.
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,62}", value):
        raise ValueError("invalid board or posting identifier")
    return value


def _string(value):
    if value is None:
        return ""
    if not isinstance(value, str):
        raise ValueError("invalid job text field")
    return value.strip()


def _items(value):
    if value is None:
        return []
    if not isinstance(value, list):
        raise ValueError("expected a list of job details")
    return value


def _locations(row, source):
    if source == "keka":
        places = _items(row.get("jobLocations"))
        fields = ("name", "city", "state", "countryCode")
    else:
        places = _items(row.get("locations")) or [row]
        fields = ("city", "region", "state", "country", "countryCode")
    for place in places:
        if not isinstance(place, dict) or not isinstance(place.get("hidden", False), bool):
            raise ValueError("invalid job location")
        if not place.get("hidden"):
            parts = dict.fromkeys(_string(place.get(key)) for key in fields)
            yield ", ".join(filter(None, parts))


def _keka_facts(row):
    salary = row.get("salaryRange")
    pay = ""
    if salary is not None:
        if not isinstance(salary, dict):
            raise ValueError("invalid salary range")
        pay = _string(salary.get("salaryRangeFormat"))
        currency = _string(salary.get("currency"))
        amounts = [salary.get(key) for key in ("minimum", "maximum")]
        if any(n is not None and type(n) not in (int, float) for n in amounts):
            raise ValueError("invalid salary bounds")
        if not pay and any(n is not None for n in amounts):
            pay = f"{currency} " + " - ".join(str(n) for n in amounts if n is not None)
    # Keka's numeric job type and salary period have no documented mapping, so
    # neither is shown to the AI.
    return {
        "Department": _string(row.get("departmentName")),
        "Experience": _string(row.get("experience")),
        "Salary": _string(row.get("salaryRangeFormat")) or pay,
        "Skills": ", ".join(_string(skill) for skill in _items(row.get("skillNames"))),
    }


def _workable_facts(row):
    department = row.get("department")
    if isinstance(department, list):
        department = ", ".join(_string(part) for part in department)
    remote = row.get("telecommuting")
    if remote is not None and not isinstance(remote, bool):
        raise ValueError("invalid telecommuting flag")
    return {
        "Department": _string(department),
        "Experience": _string(row.get("experience")),
        "Education": _string(row.get("education")),
        "Employment type": _string(row.get("employment_type")),
        "Telecommuting": remote,
    }


def _parse_board(data, board, source, extras=None):
    keka = source == "keka"
    if not keka:
        data = _job_list(data)
    if not isinstance(data, list):
        raise ValueError("expected Keka job list")

    postings = {}
    locations = {}
    for row in data:
        if not isinstance(row, dict) or "description" not in row or not _string(row.get("title")):
            raise ValueError("incomplete job in board feed")
        key = row.get("id" if keka else "shortcode")
        # Keka sends its id as a number.
        key = _token(str(key) if keka and type(key) is int else key)
        description = html_to_text(_string(row["description"]))
        facts = _keka_facts(row) if keka else {**_workable_facts(row), **(extras or {}).get(key, {})}
        places = list(_locations(row, source))
        published = _string(row.get("publishedOn" if keka else "published_on"))
        if not published:
            continue
        posted = _iso_date(published)
        if not posted:
            raise ValueError("invalid publication date")
        if len(published) > 10:
            datetime.fromisoformat(published.replace("Z", "+00:00"))
        # Workable repeats a shortcode per city. Keep every visible location in feed order.
        locations.setdefault(key, {}).update(dict.fromkeys(filter(None, places)))
        lines = [f"{label}: {value}" for label, value in facts.items() if value not in (None, "")]
        posting = {
            "employerJobId": key,
            "employerTitle": row["title"],
            "url": board_job_url(source, board, key),
            "postedDate": posted,
            "updatedAt": published,
            "text": "\n".join([*lines, description]),
        }
        if key in postings and (keka or postings[key] != posting):
            raise ValueError("conflicting job identity")
        postings[key] = posting
    for key, posting in postings.items():
        posting["location"] = "; ".join(locations[key])
        if posting["location"]:
            posting["text"] = f"Location: {posting['location']}\n{posting['text']}"
    return list(postings.values())


def workable_extras(table):
    """Pay and hybrid/remote by shortcode from jobs.md; the JSON feed has neither."""
    extras = {}
    for line in table.splitlines():
        cells = [cell.strip() for cell in line.split("|")[1:-1]]
        code = re.search(r"/jobs/view/([\w-]+)\.md", line)
        # Columns: Title, Department, Location, Type, Salary, Posted, Details.
        if code and len(cells) == 7:
            facts = extras[code[1]] = {}
            if re.search(r"\d", cells[4]):
                facts["Salary"] = cells[4]
            # Only what the employer marks: no mark does not prove on-site.
            mode = re.search(r"\((Hybrid|Remote)\)", cells[2])
            if mode:
                facts["Workplace"] = mode[1]
    return extras


def patient(call, sleep=time.sleep):
    """Run a fetch; a site that says "too many requests" is asked once more, after the wait it names."""
    try:
        return call()
    except urllib.error.HTTPError as err:
        if err.code != 429:
            raise
        wait = str((err.headers or {}).get("Retry-After") or "")
        sleep(min(int(wait), 60) if wait.isdigit() else 20)
        return call()


def _posting(source, board, key, title, posted, places, facts, body, url=None):
    lines = [f"{label}: {value}" for label, value in facts.items() if value not in (None, "")]
    location = "; ".join(dict.fromkeys(filter(None, places)))
    head = [f"Location: {location}"] if location else []
    return {"employerJobId": key, "employerTitle": title, "url": url or board_job_url(source, board, key),
            "location": location, "postedDate": posted, "updatedAt": posted,
            "text": "\n".join([*head, *lines, body])}


def parse_lever(data, board):
    if not isinstance(data, list):
        raise ValueError("expected a Lever job list")
    postings = []
    for row in data:
        categories = row.get("categories") or {}
        parts = [html_to_text(row.get("description"))]
        parts += [f"{item.get('text')}\n{html_to_text(item.get('content'))}" for item in row.get("lists") or []]
        parts.append(html_to_text(row.get("additional")))
        pay = row.get("salaryRange") or {}
        # Lever gives only the day the job was created, in milliseconds.
        posted = datetime.fromtimestamp(row["createdAt"] / 1000, timezone.utc).date().isoformat()
        facts = {"Workplace": row.get("workplaceType"), "Employment type": categories.get("commitment"),
                 "Salary": f"{pay.get('currency')} {pay.get('min')} - {pay.get('max')} {pay.get('interval')}" if pay.get("min") else ""}
        postings.append(_posting("lever", board, _token(row["id"]), row["text"], posted,
                                 categories.get("allLocations") or [categories.get("location")], facts, "\n".join(parts)))
    return postings


def parse_ashby(data, board):
    postings = []
    for row in _job_list(data):
        posted = _iso_date(row.get("publishedAt"))
        if not posted or not row.get("isListed", True):
            continue
        places = [row.get("location"), *(p.get("location") for p in row.get("secondaryLocations") or [])]
        facts = {"Workplace": row.get("workplaceType"), "Employment type": row.get("employmentType")}
        postings.append(_posting("ashby", board, _token(row["id"]), row["title"], posted, places, facts,
                                 html_to_text(row.get("descriptionHtml"))))
    return postings


def parse_recruitee(data, board):
    if not isinstance(data, dict) or not isinstance(data.get("offers"), list):
        raise ValueError("feed payload missing offers list")
    postings = []
    for row in data["offers"]:
        posted, key = _iso_date(row.get("published_at")), row.get("slug")
        # A very long slug cannot be used as a job identity; that one job is left out.
        if not posted or row.get("status") != "published" or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,62}", key or ""):
            continue
        places = [p.get("name") and f"{p['name']}, {p.get('country') or ''}" for p in row.get("locations") or []]
        pay = row.get("salary") or {}
        facts = {"Closing date": _iso_date(row.get("close_at")),
                 "Workplace": "Remote" if row.get("remote") else "Hybrid" if row.get("hybrid") else "",
                 "Salary": f"{pay.get('currency')} {pay.get('min')} - {pay.get('max')} {pay.get('period')}" if pay.get("min") else ""}
        body = f"{html_to_text(row.get('description'))}\n{html_to_text(row.get('requirements'))}"
        postings.append(_posting("recruitee", board, key, row["title"], posted, places or [row.get("location")],
                                 facts, body, row.get("careers_url")))
    return postings


# Boards that answer one request with every job and its description.
OPEN_FEEDS = {
    "lever": ("https://api.lever.co/v0/postings/{board}?mode=json", parse_lever),
    "ashby": ("https://api.ashbyhq.com/posting-api/job-board/{board}", parse_ashby),
    "recruitee": ("https://{board}.recruitee.com/api/offers/", parse_recruitee),
}


def _get(url, timeout):
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    # The fixed public feed endpoints must never redirect to another tenant.
    with patient(lambda: urllib.request.build_opener(_NoRedirectHandler()).open(req, timeout=timeout)) as resp:
        if resp.status != 200:
            raise RuntimeError(f"feed returned HTTP {resp.status}")
        return resp.read().decode("utf-8")


def fetch_board(company, timeout=30):
    """Fail the whole company read if a board is malformed or only partly available."""
    if not isinstance(company, dict):
        raise ValueError("company configuration is required")
    source = company.get("source", "greenhouse")
    if source == "workday":  # its board is "tenant.wdN/Site", checked there
        from services.ai.corporate import workday  # it uses this module's helpers
        return workday.fetch(company.get("board"))
    board = _token(company.get("board"))
    if source in OPEN_FEEDS:
        url, parse = OPEN_FEEDS[source]
        return parse(json.loads(_get(url.format(board=board), timeout)), board)
    if source == "greenhouse":
        url = FEED_URL.format(board=board)
    elif source == "keka":
        if "_" in board or board.endswith("-"):
            raise ValueError("invalid Keka subdomain")
        embed = _token(company.get("embedId"))
        url = f"https://{board}.keka.com/careers/api/embedjobs/default/active/{embed}"
    elif source == "workable":
        url = f"https://apply.workable.com/api/v1/widget/accounts/{board}?details=true"
    else:
        raise ValueError("unknown job board source")
    data = json.loads(_get(url, timeout))
    if source == "greenhouse":
        return parse_jobs(data)
    extras = workable_extras(_get(f"https://apply.workable.com/{board}/jobs.md", timeout)) if source == "workable" else None
    return _parse_board(data, board, source, extras)
