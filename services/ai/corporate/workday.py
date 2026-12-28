"""Read an employer's public Workday board, the same data its own page shows."""

from datetime import date, datetime, timezone
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
import urllib.robotparser

from services.ai.corporate.feed import USER_AGENT, _posting, _token, html_to_text, patient
from services.ai.corporate.publish import _NoRedirectHandler

# The site takes only jobs this new, so older ones are never opened.
RECENT_DAYS = 3
PAGE = 20  # Workday refuses a larger page
# ponytail: fixed ceilings, so one huge employer cannot take the whole run.
MAX_PAGES, MAX_DETAILS = 5, 15
# Workday refused a reader asking once a second after a few requests.
PAUSE = 8.0
BOARD = re.compile(r"([a-z0-9][a-z0-9_-]*)\.(wd\d+)/([A-Za-z0-9_-]+)")


def parts(board):
    """("https://acme.wd3.myworkdayjobs.com", "acme", "Careers") from "acme.wd3/Careers"."""
    match = BOARD.fullmatch(board or "")
    if not match:
        raise ValueError("invalid Workday board")
    tenant, pod, site = match.groups()
    return f"https://{tenant}.{pod}.myworkdayjobs.com", tenant, site


def _request(url, body=None):
    headers = {"User-Agent": USER_AGENT, "Accept": "*/*" if url.endswith(".txt") else "application/json"}
    if body is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=None if body is None else json.dumps(body).encode(), headers=headers)
    with patient(lambda: urllib.request.build_opener(_NoRedirectHandler()).open(req, timeout=30)) as response:
        return response.read().decode("utf-8")


def require_allowed(host, site, request=_request):
    """Raise when the board's robots.txt closes it, or cannot be read."""
    rules = urllib.robotparser.RobotFileParser()
    try:
        rules.parse(request(f"{host}/robots.txt").splitlines())
    except urllib.error.HTTPError as err:
        if err.code not in (404, 410):
            raise
        rules.parse([])
    if not rules.can_fetch(USER_AGENT, f"{host}/{site}/"):
        raise ValueError("Workday board disallowed by robots.txt")


def _recent(words):
    """Workday says "Posted Today", "Posted Yesterday", "Posted 4 Days Ago" or "Posted 30+ Days Ago"."""
    text = str(words or "").lower()
    days = re.search(r"posted (\d+) days? ago", text)
    return "today" in text or "yesterday" in text or bool(days) and int(days[1]) <= RECENT_DAYS


def is_open(info, today=None):
    """True or False only when the record itself says; None when it does not."""
    today = today or datetime.now(timezone.utc).date()
    end = str(info.get("endDate") or "")[:10]
    if info.get("canApply") is False or info.get("posted") is False or end and date.fromisoformat(end) < today:
        return False
    return True if info.get("canApply") is True else None


def same_job(info, host, site, path):
    """The record must give the address of the job that was asked for, on the same board."""
    match = JOB_URL.match(str(info.get("externalUrl") or ""))
    return bool(match) and (f"https://{match[1]}.myworkdayjobs.com" == host and match[2].lower() == site.lower()
                            and match[3].rsplit("/", 1)[-1] == path.rsplit("/", 1)[-1])


def _to_posting(info, board):
    country = (info.get("country") or {}).get("descriptor")
    places = [", ".join(filter(None, (info.get("location"), country))), *(info.get("additionalLocations") or [])]
    facts = {"Employment type": info.get("timeType"), "Workplace": info.get("remoteType"),
             "Closing date": str(info.get("endDate") or "")[:10]}
    posted = date.fromisoformat(str(info["startDate"])[:10]).isoformat()
    return _posting("workday", board, _token(info["jobReqId"]), info["title"], posted, places, facts,
                    html_to_text(info.get("jobDescription")), info["externalUrl"])


def fetch(board, request=_request, sleep=time.sleep):
    """Recently posted, open jobs. An empty list means none are new, not that the board is empty."""
    host, tenant, site = parts(board)
    require_allowed(host, site, request)
    api = f"{host}/wday/cxs/{tenant}/{site}"
    paths = []
    for page in range(MAX_PAGES):
        sleep(PAUSE)
        data = json.loads(request(f"{api}/jobs", {"limit": PAGE, "offset": page * PAGE, "appliedFacets": {}, "searchText": ""}))
        rows = data.get("jobPostings")
        if not isinstance(rows, list):
            raise ValueError("feed payload missing jobs list")
        recent = [r["externalPath"] for r in rows if _recent(r.get("postedOn")) and str(r.get("externalPath", "")).startswith("/job/")]
        paths += recent
        # Newest come first, so the first page with nothing recent ends the read.
        if not recent or len(rows) < PAGE:
            break
    postings = {}
    for path in list(dict.fromkeys(paths))[:MAX_DETAILS]:
        sleep(PAUSE)
        try:
            info = json.loads(request(api + urllib.parse.quote(path, safe="/%")))["jobPostingInfo"]
            if is_open(info) and same_job(info, host, site, path):
                posting = _to_posting(info, board)
                postings[posting["employerJobId"]] = posting
        except (urllib.error.HTTPError, KeyError, TypeError, ValueError) as err:
            # One unreadable job is left out. Being refused ends the read, keeping what was read.
            if isinstance(err, urllib.error.HTTPError) and err.code == 429:
                if not postings:
                    raise
                break
    return list(postings.values())


# The public address of a job: host, an optional language, the site, then the job.
JOB_URL = re.compile(r"https://([a-z0-9_-]+\.wd\d+)\.myworkdayjobs\.com/(?:[a-z]{2}-[A-Z]{2}/)?([A-Za-z0-9_-]+)(/job/[^?#]+)")


def gone(url, request=_request):
    """True when Workday says the job is closed, False when it is open, None when unsure."""
    match = JOB_URL.match(url)
    if not match:
        return None
    host, tenant, site = parts(f"{match[1]}/{match[2]}")
    try:
        require_allowed(host, site, request)
        path = re.sub(r"/apply(/.*)?$", "", match[3])
        info = json.loads(request(f"{host}/wday/cxs/{tenant}/{site}{path}"))["jobPostingInfo"]
        state = is_open(info)
        return None if state is None else not state
    except urllib.error.HTTPError as err:
        if err.code in (404, 410):
            return True
        # Workday's own "permission denied" for a job taken down; a bot block has no such code.
        if err.code == 403:
            try:
                return True if json.load(err).get("errorCode") == "S22" else None
            except Exception:
                return None
        return None
    except Exception:
        return None
