"""Pure validation rules mirroring src/lib/corporate-jobs/parse-job.ts."""

from datetime import date, datetime, timezone
import math
import re
import urllib.parse

FIELDS = frozenset(
    {
        "SOFTWARE", "DATA", "DESIGN", "PRODUCT", "ENGINEERING",
        "MANUFACTURING", "CONSTRUCTION", "SALES", "MARKETING", "FINANCE",
        "HR", "LEGAL", "OPERATIONS", "LOGISTICS", "CUSTOMER_SUPPORT",
        "HEALTHCARE", "EDUCATION", "RETAIL", "HOSPITALITY", "OTHER",
    }
)
JOB_TYPES = frozenset({"FULL_TIME", "PART_TIME", "CONTRACT", "INTERNSHIP"})
WORK_MODES = frozenset({"ONSITE", "HYBRID", "REMOTE"})
REMOTE_SCOPES = frozenset({"WORLDWIDE", "LIMITED", "UNKNOWN"})
SALARY_PERIODS = frozenset({"HOUR", "DAY", "MONTH", "YEAR"})

# Keep in step with ACCEPTED in src/lib/corporate-jobs/parse-job.ts.
ACCEPTED = frozenset(
    """company employerJobId sourceUrl applyUrl title employerTitle seoTitle
    seoDescription field role summary
    countryCode region city employmentType workMode remoteScope remoteRegions
    eligibilityQuote visaSponsorship experienceMinYears experienceMaxYears education mustHaveSkills
    goodToHaveSkills languages licences benefits workingHours officeDaysPerWeek
    salaryMin salaryMax salaryCurrency salaryPeriod commission postedDate
    closingDate""".split()
)

REQUIRED = (
    "title", "employerTitle", "seoTitle", "seoDescription",
    "field", "role", "summary", "sourceUrl", "applyUrl",
)

TEXT_LIMITS = {
    "employerJobId": 300,
    "sourceUrl": 2000,
    "applyUrl": 2000,
    "title": 300,
    "employerTitle": 300,
    "seoTitle": 70,
    "seoDescription": 170,
    "role": 300,
    "summary": 2000,
    "region": 300,
    "city": 300,
    "eligibilityQuote": 1000,
    "education": 500,
    "benefits": 1000,
    "workingHours": 300,
    "commission": 500,
}

ENUMS = {
    "field": FIELDS,
    "employmentType": JOB_TYPES,
    "workMode": WORK_MODES,
    "remoteScope": REMOTE_SCOPES,
    "salaryPeriod": SALARY_PERIODS,
}

LIST_KEYS = ("remoteRegions", "mustHaveSkills", "goodToHaveSkills", "languages", "licences")
NUMBER_KEYS = ("experienceMinYears", "experienceMaxYears", "officeDaysPerWeek", "salaryMin", "salaryMax")

_DATE_RE = re.compile(r"\d{4}-\d{2}-\d{2}")
_BAD_URL_CHARS = re.compile(r"[\s\x00-\x1f\x7f]")


def _is_text(value, limit):
    return isinstance(value, str) and bool(value.strip()) and len(value) <= limit and "\x00" not in value


def _is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and 0 <= value < 1e12


def _parse_date(value):
    if not isinstance(value, str) or not _DATE_RE.fullmatch(value):
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


def _normalize_ws(value):
    return re.sub(r"\s+", " ", value).strip()


def posted_within_days(posted_date, days, today=None):
    """True when posted_date is YYYY-MM-DD and at most `days` old (allowing 1 day ahead for timezones)."""
    parsed = _parse_date(posted_date)
    if parsed is None:
        return False
    ref = today if today is not None else datetime.now(timezone.utc).date()
    age = (ref - parsed).days
    return -1 <= age <= days


def board_job_url(source, board, job_id):
    if source == "keka":
        return f"https://{board}.keka.com/careers/jobdetails/{job_id}"
    if source == "lever":
        return f"https://jobs.lever.co/{board}/{job_id}"
    if source == "ashby":
        return f"https://jobs.ashbyhq.com/{board}/{job_id}"
    return f"https://apply.workable.com/{board}/j/{job_id}"


def allowed_url(url, domains, board=None, source="greenhouse"):
    """Shared recruiting hosts need a tenant check even if listed in domains."""
    if not isinstance(url, str) or not url or _BAD_URL_CHARS.search(url):
        return False
    try:
        parsed = urllib.parse.urlsplit(url)
    except ValueError:
        return False
    if parsed.scheme != "https" or parsed.username is not None or parsed.password is not None or not parsed.hostname:
        return False
    host = parsed.hostname.lower().rstrip(".")
    if host == "keka.com" or host.endswith(".keka.com"):
        return source == "keka" and bool(board) and parsed.netloc == f"{board}.keka.com"
    if host == "workable.com" or host.endswith(".workable.com"):
        return (source == "workable" and bool(board) and parsed.netloc == "apply.workable.com"
                and parsed.path.startswith(f"/{board}/"))
    if host == "greenhouse.io" or host.endswith(".greenhouse.io"):
        return source == "greenhouse" and (board is None or parsed.path.lower().startswith(f"/{board.lower()}/"))
    for name, shared in (("lever", "lever.co"), ("ashby", "ashbyhq.com")):
        if host == shared or host.endswith("." + shared):  # one host for every employer
            return (source == name and bool(board) and parsed.netloc == f"jobs.{shared}"
                    and parsed.path.lower().startswith(f"/{board.lower()}/"))
    if host == "myworkdayjobs.com" or host.endswith(".myworkdayjobs.com"):
        if source != "workday" or not board or "/" not in board:
            return False
        tenant, site = board.split("/", 1)
        return (parsed.netloc.lower() == f"{tenant}.myworkdayjobs.com"
                and bool(re.match(rf"/(?:[a-z]{{2}}-[a-z]{{2}}/)?{re.escape(site.lower())}/", parsed.path.lower())))
    if host.endswith(".recruitee.com"):
        return source == "recruitee" and bool(board) and parsed.netloc == f"{board}.recruitee.com"
    allowed = {d.lower().strip().strip(".") for d in domains if isinstance(d, str) and d.strip()}
    return any(host == d or host.endswith("." + d) for d in allowed)


def apply_url_matches_job(url, domains, board, job_id, source="greenhouse"):
    """Require the job on its own board, even after a redirect."""
    if not allowed_url(url, domains, board, source):
        return f"applyUrl disallowed host or board /{board}/: {url}"
    job_key = str(job_id) if job_id is not None else ""
    if source == "workday":  # the address ends "_<id>", with "-1" and so on for a repost
        path = urllib.parse.urlsplit(url).path.rstrip("/")
        on_workday = (urllib.parse.urlsplit(url).hostname or "").endswith(".myworkdayjobs.com")
        if not on_workday or not job_key or not re.search(rf"_{re.escape(job_key)}(?:-\d+)?$", path):
            return f"applyUrl does not match board and employerJobId {job_key}: {url}"
        return ""
    if source == "recruitee":  # often served from the employer's own domain
        if not job_key or urllib.parse.urlsplit(url).path.rstrip("/") != f"/o/{job_key}":
            return f"applyUrl does not match board and employerJobId {job_key}: {url}"
        return ""
    if source in ("keka", "workable", "lever", "ashby"):
        # IDs in tracking parameters or longer IDs cannot identify the posting.
        parsed = urllib.parse.urlsplit(url)
        route = parsed._replace(query="", fragment="").geturl().removesuffix("/")
        if not job_key or route != board_job_url(source, board, job_key):
            return f"applyUrl does not match board and employerJobId {job_key}: {url}"
        return ""
    if not job_key or job_key not in url:
        return f"applyUrl missing employerJobId {job_key}: {url}"
    return ""


def clean_source_url(url):
    """Remove utm_ parameters and non-route fragments, matching clean-url.ts."""
    parsed = urllib.parse.urlsplit(url)
    query = urllib.parse.urlencode(
        [(k, v) for k, v in urllib.parse.parse_qsl(parsed.query, keep_blank_values=True) if not k.lower().startswith("utm_")]
    )
    fragment = parsed.fragment if parsed.fragment.startswith(("/", "!/")) else ""
    return urllib.parse.urlunsplit((parsed.scheme, parsed.netloc, parsed.path, query, fragment))


def quote_in_text(quote, page_text):
    """True when an optional eligibility quote appears in page_text ignoring whitespace."""
    if quote is None:
        return True
    if not isinstance(quote, str) or not isinstance(page_text, str):
        return False
    needle = _normalize_ws(quote)
    return bool(needle) and needle in _normalize_ws(page_text)


def clean_job(raw):
    """Drop unknown keys and None values; trim valid strings and uppercase ASCII codes."""
    if not isinstance(raw, dict):
        return {}
    out = {}
    for key, value in raw.items():
        if key not in ACCEPTED or value is None:
            continue
        if key == "company":
            if isinstance(value, dict):
                comp = {}
                for ck in ("name", "careersUrl"):
                    cv = value.get(ck)
                    if cv is not None:
                        comp[ck] = cv.strip() if isinstance(cv, str) and cv.strip() else cv
                out["company"] = comp
            else:
                out["company"] = value
        elif key in ("countryCode", "salaryCurrency") and isinstance(value, str):
            trimmed = value.strip()
            expected = 2 if key == "countryCode" else 3
            out[key] = trimmed.upper() if re.fullmatch(rf"[A-Za-z]{{{expected}}}", trimmed) else value
        elif key in LIST_KEYS and isinstance(value, list):
            out[key] = [item.strip() if isinstance(item, str) and item.strip() else item for item in value]
        elif isinstance(value, str) and key not in ("applyUrl", "sourceUrl"):
            out[key] = value.strip() if value.strip() else value
        else:
            out[key] = value
    return out


_WORK_MODE_WORDS = {
    "ONSITE": r"on[- ]?site|in[- ]office|work(?:ing)? from (?:the |our )?office|office[- ]based",
    "HYBRID": r"hybrid",
    "REMOTE": r"remote|work(?:ing)? from home",
}
_NUMBER_WORDS = ("zero", "one", "two", "three", "four", "five", "six", "seven")


def drop_unstated(job, page_text):
    """Remove work mode and office days the page never states; the AI guessed both from the city."""
    words = _WORK_MODE_WORDS.get(job.get("workMode"))
    if words and not re.search(words, page_text, re.I):
        del job["workMode"]
    for key in ("experienceMinYears", "experienceMaxYears"):
        years = job.get(key)
        if _is_number(years):
            word = f"|{_NUMBER_WORDS[int(years)]}" if years in range(8) else ""
            # The number must sit beside "years", as in "3+ years" or "3 to 5 yrs".
            said = rf"\b(?:{years:g}{word})\b[^.\n]{{0,25}}?(?:years?|yrs?)\b"
            if not re.search(said, page_text, re.I):
                del job[key]
    days = job.get("officeDaysPerWeek")
    if _is_number(days) and days in range(8):
        number = rf"(?:{int(days)}|{_NUMBER_WORDS[int(days)]})"
        said = rf"\b{number}[\s-]+days?[\s-]+(?:(?:a|per|each|in a)[\s-]+week|working|(?:in|from) (?:the |our )?office|on[- ]?site)"
        if not re.search(said, page_text, re.I):
            del job["officeDaysPerWeek"]


def check_job(raw, page_text, domains, days=3, today=None, board=None, source="greenhouse"):
    """Clean a candidate job and return (cleaned_job, hold_reasons)."""
    if not isinstance(raw, dict):
        return {}, ["job record must be an object"]
    job = clean_job(raw)
    drop_unstated(job, page_text or "")
    reasons = []
    ref = today if today is not None else datetime.now(timezone.utc).date()

    company = job.get("company")
    if not isinstance(company, dict):
        reasons.append("missing company")
    else:
        if not _is_text(company.get("name"), 300):
            reasons.append("missing or invalid company.name")
        careers_url = company.get("careersUrl")
        if not _is_text(careers_url, 2000) or not allowed_url(careers_url, domains, board, source):
            reasons.append("missing or invalid company.careersUrl")

    for key in REQUIRED:
        if key not in job or not _is_text(job.get(key), TEXT_LIMITS[key] if key in TEXT_LIMITS else 300):
            if key in ("applyUrl", "summary"):
                reasons.append(f"missing or invalid {key}")
            elif key not in job or not isinstance(job.get(key), str) or not job[key].strip():
                reasons.append(f"missing {key}")
            else:
                reasons.append(f"{key} exceeds limit or is invalid")

    for key in ("sourceUrl", "applyUrl"):
        val = job.get(key)
        if _is_text(val, TEXT_LIMITS[key]):
            if source in ("keka", "workable", "lever", "ashby", "recruitee", "workday"):
                reason = apply_url_matches_job(val, domains, board, job.get("employerJobId"), source)
                if reason:
                    reasons.append(reason.replace("applyUrl", key, 1))
            elif not allowed_url(val, domains, board, source):
                reasons.append(f"{key} host is not allowed")

    for key, limit in TEXT_LIMITS.items():
        if key in REQUIRED or key not in job:
            continue
        if not _is_text(job[key], limit):
            reasons.append(f"{key} exceeds {limit} chars or is invalid")

    for key, allowed in ENUMS.items():
        if key in job and job[key] not in allowed:
            reasons.append(f"invalid {key}")

    role = job.get("role")
    if isinstance(role, str) and role.strip() and not any(ch.isalnum() or ch in "+#" for ch in role):
        reasons.append("invalid role")

    for key, length in (("countryCode", 2), ("salaryCurrency", 3)):
        if key in job:
            val = job[key]
            if not isinstance(val, str) or not re.fullmatch(rf"[A-Za-z]{{{length}}}", val):
                reasons.append(f"invalid {key}")

    for key in ("region", "city"):
        if isinstance(job.get(key), str) and "|" in job[key]:
            reasons.append(f"{key} must not contain |")

    for key in LIST_KEYS:
        if key in job:
            val = job[key]
            if not isinstance(val, list) or len(val) > 50 or not all(_is_text(item, 200) for item in val):
                reasons.append(f"invalid {key} (max 50 items of 200 chars)")

    for key in NUMBER_KEYS:
        if key in job and not _is_number(job[key]):
            reasons.append(f"invalid {key}")

    if "visaSponsorship" in job and not isinstance(job["visaSponsorship"], bool):
        reasons.append("invalid visaSponsorship")

    for key in ("postedDate", "closingDate"):
        if key in job and _parse_date(job[key]) is None:
            reasons.append(f"invalid {key}")

    if "postedDate" in job and _parse_date(job["postedDate"]) is not None:
        if not posted_within_days(job["postedDate"], days, today=ref):
            reasons.append(f"postedDate outside last {days} days")

    closing = _parse_date(job.get("closingDate")) if "closingDate" in job else None
    if closing is not None and closing < ref:
        reasons.append("closingDate is in the past")

    if "eligibilityQuote" in job and not quote_in_text(job["eligibilityQuote"], page_text):
        reasons.append("eligibilityQuote not found in page text")

    has_place = any(key in job and _is_text(job.get(key), 300) for key in ("countryCode", "region", "city"))
    if not has_place:
        if job.get("remoteScope") not in REMOTE_SCOPES or job.get("workMode") in ("ONSITE", "HYBRID"):
            reasons.append("missing location or remoteScope")

    smin, smax = job.get("salaryMin"), job.get("salaryMax")
    has_pay = (smin is not None) or (smax is not None)
    if has_pay and "salaryCurrency" not in job:
        reasons.append("salaryCurrency required when pay is stated")
    if _is_number(smin) and _is_number(smax) and smin > smax:
        reasons.append("salaryMin exceeds salaryMax")

    emin, emax = job.get("experienceMinYears"), job.get("experienceMaxYears")
    if _is_number(emin) and emin > 60:
        reasons.append("experienceMinYears exceeds 60")
    if _is_number(emax) and (emax > 60 or emax < (emin if _is_number(emin) else 0)):
        reasons.append("invalid experienceMaxYears")

    office = job.get("officeDaysPerWeek")
    if _is_number(office) and (not float(office).is_integer() or office > 7):
        reasons.append("invalid officeDaysPerWeek")

    if "sourceUrl" in job and isinstance(company, dict) and job.get("sourceUrl") == company.get("careersUrl"):
        if not _is_text(job.get("employerJobId"), 300):
            reasons.append("employerJobId required when sourceUrl is careersUrl")

    return job, list(dict.fromkeys(reasons))
