"""URL, text and job catalogue helpers used to ground collection."""

import html
import json
import pathlib
import re
import urllib.error
import urllib.parse
import urllib.request

CAT_URL = "https://hodivo.app/api/jobs?limit=100&page={}"

UA = "Mozilla/5.0 (compatible; HodivoTrialBot/1.0)"

BAD_HOSTS = (
    "sarkariresult", "freejobalert", "testbook", "adda247", "careerpower",
    "rojgarpulse", "rayacademyias", "jagranjosh", "shiksha", "careers360",
    "indiatoday", "ndtv", "hindustantimes", "timesofindia", "youtube",
    "t.me", "facebook", "linkedin", "wikipedia",
)

OFFICIAL_TLDS = ("gov.in", "nic.in", "ac.in", "res.in", "edu.in", "bank.in")

STOP = {
    "recruitment", "vacancy", "vacancies", "job", "jobs", "post", "posts",
    "bharti", "notification", "notice", "advt", "advert", "advertisement",
    "apply", "online", "form", "latest", "govt", "government", "of", "the",
    "and", "for", "in", "to", "a", "an", "on", "at", "by", "with", "2024",
    "2025", "2026", "2027", "india", "indian", "state", "department", "board",
    "commission", "limited", "ltd", "corp", "corporation", "exam", "examination",
}

FACTS = ("opening_date", "last_date", "vacancies", "min_age", "max_age", "general_fee", "qualification")

RETRY_FACTS = ("last_date", "min_age", "max_age", "general_fee", "vacancies")

def load_env(path=".env"):
    env, p = {}, pathlib.Path(path)
    if not p.exists():
        return env
    for line in p.read_text(encoding="utf-8", errors="ignore").splitlines():
        s = line.strip()
        if not s or s.startswith("#"):
            continue
        if s.startswith("export "):
            s = s[7:].strip()
        if "=" in s:
            k, v = s.split("=", 1)
            env[k.strip()] = v.strip().strip("'\"")
    return env

def parse_json(text, want_array=False):
    if not text:
        raise ValueError("empty response")
    s = re.sub(r"^```(?:json)?\s*|\s*```$", "", text.strip(), flags=re.I)
    try:
        v = json.loads(s)
        if not want_array or isinstance(v, list):
            return v
    except json.JSONDecodeError:
        pass
    dec, targets = json.JSONDecoder(), ("[" if want_array else "[{")
    for i, ch in enumerate(s):
        if ch in targets:
            try:
                v, _ = dec.raw_decode(s, i)
                if not want_array or isinstance(v, list):
                    return v
            except json.JSONDecodeError:
                continue
    raise ValueError("no valid JSON found")

class _NoRedir(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

def resolve_url(url):
    if not isinstance(url, str) or not url.startswith("http"):
        return None
    opener, cur = urllib.request.build_opener(_NoRedir), url
    for _ in range(4):
        try:
            with opener.open(urllib.request.Request(cur, headers={"User-Agent": UA}), timeout=15) as r:
                loc = r.headers.get("Location")
                if not loc:
                    return cur
                cur = urllib.parse.urljoin(cur, loc)
        except urllib.error.HTTPError as e:
            loc = e.headers.get("Location") if e.headers else None
            if not loc:
                return cur
            cur = urllib.parse.urljoin(cur, loc)
        except Exception:
            return cur
    return cur

KNOWN_HOSTS = set()

def is_official(url):
    if not url or not isinstance(url, str):
        return False
    u = urllib.parse.urlparse(url)
    host = (u.hostname or "").lower()
    if u.scheme not in ("http", "https") or not host or any(b in host for b in BAD_HOSTS):
        return False
    return host.removeprefix("www.") in KNOWN_HOSTS or any(host == t or host.endswith("." + t) for t in OFFICIAL_TLDS)

def fetch_bytes(url):
    limit = 15 * 1024 * 1024
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=25) as r:
            data = r.read(limit + 1)
        return data if len(data) <= limit else None
    except Exception:
        return None

def html_text(raw):
    s = raw.decode("utf-8", "replace")
    s = re.sub(r"(?is)<(script|style|noscript)[^>]*>.*?</\1>", " ", s)
    s = re.sub(r"(?s)<[^>]+>", " ", s)
    return re.sub(r"\s+", " ", html.unescape(s)).strip()[:60000]

def tokens(s):
    return {w for w in re.findall(r"[a-z0-9]+", (s or "").lower()) if len(w) > 1 and w not in STOP}

def _catalogue_page(page, attempts=3):
    # The run cannot tell new jobs from published ones without this, so one slow reply must not end it.
    for attempt in range(1, attempts + 1):
        try:
            with urllib.request.urlopen(urllib.request.Request(CAT_URL.format(page), headers={"User-Agent": UA}), timeout=60) as r:
                return json.loads(r.read().decode("utf-8", "replace"))
        except (OSError, ValueError):
            if attempt == attempts:
                raise

def fetch_catalogue():
    seen, items, page = set(), [], 1
    while True:
        d = _catalogue_page(page)
        rows, total = d.get("data") or [], (d.get("pagination") or {}).get("totalItems", 0)
        before = len(seen)
        for row in rows:
            src = row.get("source") or {}
            # Sites already published on Hodivo count as the recruiter's own, even outside gov domains.
            for u in (src.get("officialSiteUrl"), src.get("applyUrl")):
                h = (urllib.parse.urlparse(u or "").hostname or "").lower().removeprefix("www.")
                if h and not any(b in h for b in BAD_HOSTS):
                    KNOWN_HOSTS.add(h)
            if row.get("id") is not None and row["id"] not in seen:
                seen.add(row["id"])
                items.append(row)
        if len(seen) == before or len(seen) >= total:
            return items
        page += 1
