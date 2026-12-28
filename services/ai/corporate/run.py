"""CLI entry point for the corporate job collector."""

import argparse
from datetime import date, datetime, timezone
import json
import os
from pathlib import Path
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

from services.ai.corporate.checks import apply_url_matches_job, check_job, posted_within_days
from services.ai.corporate.extract import extract_and_check, format_page_text, prompt_hash
from services.ai.corporate.feed import USER_AGENT, fetch_board
from services.ai.corporate.pages import UnmatchedLargePage, job_posting, list_jobs
from services.ai.corporate import directory, rotation
from services.ai.corporate.publish import fetch_roles, publish_jobs, require_local_api
from services.ai.corporate.runners import RunnerPool

COMPANIES_PATH = Path(__file__).with_name("companies.json")
OUTPUT_DIR = Path(__file__).resolve().parents[3] / "outputs" / "corporate"
CACHE_PATH = OUTPUT_DIR / "cache.json"
LOCATIONS_PATH = OUTPUT_DIR / "locations.json"
DISCOVERED_PATH = OUTPUT_DIR / "discovered.json"
ROTATION_PATH = OUTPUT_DIR / "rotation.json"
SEEN_PATH = OUTPUT_DIR / "seen.json"
EMPTY_PATH = OUTPUT_DIR / "empty.json"
# A page with no jobs twice running is rested, not deleted: it may only be a quiet month.
EMPTY_LIMIT, REST_DAYS = 2, 30
LOCATION_KEYS = ("countryCode", "region", "city")


class _AllowedRedirectHandler(urllib.request.HTTPRedirectHandler):
    def __init__(self, validate):
        self.validate = validate

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        resolved = urllib.parse.urljoin(req.full_url, newurl)
        # Reject cross-tenant redirects before making the next request.
        reason = self.validate(resolved)
        if reason:
            raise urllib.error.URLError(reason)
        return super().redirect_request(req, fp, code, msg, headers, resolved)


def check_apply_link(url, domains, board, job_id, timeout=15, source="greenhouse"):
    """Confirm the apply link opens via HEAD/GET and ends on an allowed URL matching board and job_id."""
    def validate(target):
        return apply_url_matches_job(target, domains, board, job_id, source)

    reason = validate(url)
    if reason:
        return False, reason
    opener = urllib.request.build_opener(_AllowedRedirectHandler(validate))
    for method in ("HEAD", "GET"):
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT}, method=method)
        try:
            with opener.open(req, timeout=timeout) as resp:
                if not (200 <= resp.status < 400):
                    return False, f"applyUrl returned HTTP {resp.status}"
                reason = validate(resp.geturl())
                if reason:
                    return False, reason
                return True, ""
        except urllib.error.HTTPError as err:
            if method == "HEAD" and err.code in (308, 400, 403, 405, 501):
                continue
            return False, f"applyUrl returned HTTP {err.code}"
        except (OSError, ValueError, urllib.error.URLError) as err:
            return False, f"applyUrl check failed: {err}"
    return False, "applyUrl check failed"


def load_json_file(path, default):
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as err:
        print(f"warning: could not read {path}: {err}")
        return default


def write_json_atomic(path, payload):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, ensure_ascii=False, indent=2)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp, path)
    except Exception:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise


def cache_key(company, posting, version=None):
    """A renamed company or a changed job or prompt is read again."""
    prompt_id = version if version is not None else prompt_hash()
    return f"{company['board']}:{company['name']}:{posting['employerJobId']}:{posting.get('updatedAt') or posting['postedDate']}:{prompt_id}"


def location_store_key(board, posting):
    return json.dumps([board, str(posting["employerJobId"]), posting.get("location") or ""])


def apply_saved_location(job, saved):
    """Overwrite countryCode, region and city on job to match an earlier run."""
    for key in LOCATION_KEYS:
        if key in saved:
            job[key] = saved[key]
        else:
            job.pop(key, None)


def record_location(locations, key, index, cleaned):
    """Store cleaned location fields at position `index` if not already saved."""
    slots = locations.get(key)
    if not isinstance(slots, list):
        slots = []
        locations[key] = slots
    if index < len(slots) and isinstance(slots[index], dict):
        return False
    while len(slots) <= index:
        slots.append(None)
    slots[index] = {k: cleaned[k] for k in LOCATION_KEYS if isinstance(cleaned.get(k), str) and cleaned[k].strip()}
    return True


def select_companies(companies, name_filter):
    if not name_filter:
        return companies
    needle = name_filter.strip().lower()
    return [c for c in companies if c["name"].lower() == needle or c["board"].lower() == needle]


def resting(record, today=None):
    """True while a careers page that kept listing nothing is being left alone."""
    if not record or record["misses"] < EMPTY_LIMIT:
        return False
    return ((today or datetime.now(timezone.utc).date()) - date.fromisoformat(record["last"])).days < REST_DAYS


def note_listing(empty, url, found, today=None):
    """Count empty visits in a row; a visit that lists jobs clears the count."""
    if found:
        empty.pop(url, None)
    else:
        misses = empty.get(url, {}).get("misses", 0) + 1
        empty[url] = {"misses": misses, "last": (today or datetime.now(timezone.utc).date()).isoformat()}
    write_json_atomic(EMPTY_PATH, empty)


def rotation_companies(cities_per_run, per_city):
    """This run's cities: employers found before, plus new ones the AI finds now.

    Also returns the cursor to save once the run has finished with them.
    """
    cursor = load_json_file(ROTATION_PATH, {})
    discovered = load_json_file(DISCOVERED_PATH, {})
    slot, picked, _ = rotation.next_cities(cursor, cities_per_run)
    empty = load_json_file(EMPTY_PATH, {})
    chosen, searched = {}, []
    # One more search per country, for employers outside the listed cities.
    countries = [(code, None) for code in dict.fromkeys(code for code, _ in picked)]
    for country, city in picked + countries:
        place = city or rotation.COUNTRY_NAMES[country]
        listed = discovered.setdefault(f"{country}:{city or '*'}", [])
        # Known for this city only: one employer can be hiring in several cities.
        # A country search skips everything already known in that country.
        known = {c["careersUrl"] for key, companies in discovered.items()
                 if key == f"{country}:{city}" or (not city and key.startswith(f"{country}:"))
                 for c in companies}
        try:
            new = rotation.discover(country, city, known, per_city)
            failed = False
        except Exception as err:
            print(f"{place}: search failed ({err})")
            new, failed = [], True
        if city:  # only city searches move the cursor
            searched.append(not failed)
        if city:  # a second source that needs no AI, listed first so the search's finds stay newest
            try:
                extra = directory.find(country, city, known | {c["careersUrl"] for c in new}, per_city)
                listed.extend(extra)
                print(f"{place}, {country}: {len(extra)} more from Wikidata")
            except Exception as err:
                print(f"{place}: Wikidata failed ({err})")
        listed.extend(new)
        write_json_atomic(DISCOVERED_PATH, discovered)
        print(f"{place}, {country}: {len(new)} new employers, {len(listed)} known")
        # Pages cost an AI call to list: only this run's places, and the newest few.
        pages = [c for c in listed if c["source"] == "page" and not resting(empty.get(c["careersUrl"]))]
        for company in pages[-per_city * 2:]:
            chosen.setdefault(company["careersUrl"], {**company, "cities": [place]})
    # Feeds are free to list, so every known one is read and filtered to all the owner's cities.
    everywhere = rotation.all_places()
    for companies in discovered.values():
        for company in companies:
            if company["source"] != "page" and company["careersUrl"] not in chosen:
                if not rotation.still_linked(company):
                    print(f"{company['name']}: careers page does not show its job board now; skipped")
                    continue
                chosen.setdefault(company["careersUrl"], {**company, "cities": everywhere})
    # Move past only the cities searched before the first failure, so that one is tried again.
    done = searched.index(False) if False in searched else len(searched)
    resume = rotation.next_cities(cursor, done)[2] if done else None
    return list(chosen.values()), None if resume is None else {**cursor, slot: resume}


def update_page_state(seen, state, url, *, pending=None, mark_seen=False, defer=False, retry=False):
    if retry and url in state["seen"]:
        state["seen"].remove(url)
    if pending is not None and pending in state["pending"]:
        state["pending"].remove(pending)
    if url in state["deferred"]:
        state["deferred"].remove(url)
    if defer:
        state["deferred"].append(url)
    if mark_seen and url not in state["seen"]:
        state["seen"].append(url)
    if not state["pending"]:
        state["complete"] = True
    write_json_atomic(SEEN_PATH, seen)


def main(argv=None):
    # Remove secrets from the environment before any AI subprocess can inherit them.
    token = os.environ.pop("INGEST_TOKEN", "")
    os.environ.pop("INGEST_TOKEN_FILE", None)

    parser = argparse.ArgumentParser(description="Collect fresh corporate jobs from public job boards.")
    parser.add_argument("--days", type=int, default=3, help="Max posting age in days (default: 3).")
    parser.add_argument("--per-company", type=int, default=3, help="Max postings per company (default: 3).")
    parser.add_argument("--rotate", type=int, default=0, help="Search this many of the time slot's cities instead of companies.json.")
    parser.add_argument("--per-city", type=int, default=3, help="Max new employers per city with --rotate (default: 3).")
    parser.add_argument("--company", default="", help="Only run one company by name or board.")
    parser.add_argument("--include-existing", action="store_true", help="Extract existing undated page jobs (dry run only).")
    parser.add_argument("--publish", action="store_true", help="POST ready jobs to local HODIVO_API.")
    args = parser.parse_args(argv)

    if args.publish and args.include_existing:
        parser.error("--include-existing cannot be used with --publish")
    api = require_local_api() if args.publish else None
    if args.publish and not token:
        raise SystemExit("INGEST_TOKEN is required with --publish")

    companies = [] if args.rotate else select_companies(json.loads(COMPANIES_PATH.read_text(encoding="utf-8")), args.company)
    if not companies and not args.rotate:
        raise SystemExit(f"No company matched {args.company!r}")

    roles = []
    if args.publish:
        roles = fetch_roles(api, token)
    elif token:
        try:
            roles = fetch_roles(token=token)
        except ValueError as err:
            print(f"warning: skipping role fetch: {err}")

    version = prompt_hash()
    cache = load_json_file(CACHE_PATH, {})
    if not isinstance(cache, dict):
        cache = {}
    locations = load_json_file(LOCATIONS_PATH, {})
    if not isinstance(locations, dict):
        locations = {}
    seen = load_json_file(SEEN_PATH, {})
    if not isinstance(seen, dict):
        seen = {}
    ready, held, skipped, failures, link_cache = [], [], [], [], {}
    empty = load_json_file(EMPTY_PATH, {})
    pages_tried, no_job_links = 0, []
    ready_pages = {}
    pool = RunnerPool()
    job_reports = []
    stopped_early = False
    if args.rotate:  # after RunnerPool(), which takes the Gemini key away from the search tools
        companies, next_cursor = rotation_companies(args.rotate, args.per_city)

    for company in companies:
        if stopped_early:
            break
        source = company.get("source", "greenhouse")
        state = None
        initial = False
        try:
            if source == "page":
                pages_tried += 1
                listed = list_jobs(company, pool.invoke)
                if not listed:
                    no_job_links.append({"company": company["name"], "careersUrl": company["careersUrl"]})
                if args.publish and args.rotate:  # only the schedule rests pages, so only it counts
                    note_listing(empty, company["careersUrl"], bool(listed))
                # An empty read must not become the baseline, or every old job looks new next time.
                if not listed:
                    raise RuntimeError("no job links found")
                state = seen.get(company["board"])
                if not isinstance(state, dict) or not isinstance(state.get("seen"), list) or not isinstance(state.get("pending"), list) or not isinstance(state.get("complete"), bool):
                    state = {"seen": [], "pending": list(listed), "complete": False}
                    seen[company["board"]] = state
                    write_json_atomic(SEEN_PATH, seen)
                deferred = state.setdefault("deferred", [])
                if not state["complete"] and not state["pending"]:
                    update_page_state(seen, state, "")
                initial = not state["complete"]
                candidates = list(state["pending"]) if initial else [j for j in listed if args.include_existing or j["url"] not in state["seen"]]
                candidates.sort(key=lambda item: deferred.index(item["url"]) + 1 if item["url"] in deferred else 0)
                candidates.sort(key=lambda item: item.get("postedDate") or "", reverse=True)
                postings = []
                for item in candidates:
                    if item.get("postedDate") and not posted_within_days(item["postedDate"], args.days):
                        update_page_state(seen, state, item["url"], pending=item if initial else None, mark_seen=True)
                candidates = [item for item in candidates if not item.get("postedDate") or posted_within_days(item["postedDate"], args.days)]
                for item in candidates[:max(0, args.per_company)]:
                    try:
                        posting = job_posting(company, item)
                    except Exception as err:
                        skipped.append(f"{company['name']}: job page failed ({err})")
                        dead = isinstance(err, UnmatchedLargePage) or isinstance(err, urllib.error.HTTPError) and err.code in (404, 410)
                        update_page_state(seen, state, item["url"], pending=item if initial and dead else None, mark_seen=dead, defer=not dead)
                        continue
                    postings.append(posting)
                    fresh_dated = posting["postedDate"] and posted_within_days(posting["postedDate"], args.days)
                    mark_seen = (initial and not posting["postedDate"] and not args.include_existing) or (posting["postedDate"] and not fresh_dated)
                    update_page_state(seen, state, item["url"], pending=item if initial else None, mark_seen=mark_seen)
                chosen = [p for p in postings if (p["postedDate"] and posted_within_days(p["postedDate"], args.days)) or
                          (not p["postedDate"] and (args.include_existing or not initial))]
            else:
                postings = fetch_board(company)
                fresh = [p for p in postings if posted_within_days(p["postedDate"], args.days)]
                if company.get("cities"):  # a worldwide board: only the cities this run is for
                    fresh = [p for p in fresh if any(rotation.in_city(p["location"], c) for c in company["cities"])]
                fresh.sort(key=lambda p: p["postedDate"], reverse=True)
                chosen = fresh[:max(0, args.per_company)]
            print(f"{company['name']}: {len(postings)} read, checking {len(chosen)}")
            # A source that returns nothing must show in the report, not pass as a quiet run.
            if company.get("source") not in ("page", "workday") and not postings:
                skipped.append(f"{company['name']}: the job board returned no jobs")
        except Exception as err:
            msg = f"{company['name']}: source read failed ({err})"
            print(f"skip: {msg}")
            skipped.append(msg)
            continue

        for posting in chosen:
            listed_url = posting.get("listedUrl", posting["url"])
            ready_start, held_start = len(ready), len(held)
            started = time.monotonic()
            attempt_start = len(pool.attempts)
            page_text = format_page_text(company, posting)
            key = cache_key(company, posting, version)
            if key in cache:
                entries = cache[key]
                print(f"  cached: {posting['employerTitle']} ({posting['employerJobId']})")
            else:
                try:
                    entries = extract_and_check(company, posting, roles, failures, invoke_fn=pool.invoke)
                except RuntimeError as err:
                    held.append(
                        {
                            "job": {"company": company["name"], "employerJobId": posting["employerJobId"], "employerTitle": posting["employerTitle"], "sourceUrl": posting["url"]},
                            "reasons": [f"AI failed: {err}"],
                        }
                    )
                    job_reports.append({"jobId": posting["employerJobId"], "company": company["name"], "seconds": round(time.monotonic() - started, 3), "attempts": pool.attempts[attempt_start:]})
                    if state is not None:
                        update_page_state(seen, state, listed_url, defer=True, retry=True)
                    if pool.exhausted():
                        print("stopping: all AI tools failed twice in a row")
                        stopped_early = True
                        break
                    continue
                except Exception as err:
                    held.append(
                        {
                            "job": {"company": company["name"], "employerJobId": posting["employerJobId"], "employerTitle": posting["employerTitle"], "sourceUrl": posting["url"]},
                            "reasons": [f"extraction error: {err}"],
                        }
                    )
                    job_reports.append({"jobId": posting["employerJobId"], "company": company["name"], "seconds": round(time.monotonic() - started, 3), "attempts": pool.attempts[attempt_start:]})
                    if state is not None:
                        update_page_state(seen, state, listed_url, defer=True, retry=True)
                    continue
                if not any(str(p).startswith(("checker failed", "correction failed")) for e in entries for p in e.get("problems", [])):
                    cache[key] = entries
                    write_json_atomic(CACHE_PATH, cache)

            loc_key = location_store_key(company["board"], posting)
            saved_locs = locations.get(loc_key) if isinstance(locations.get(loc_key), list) else []
            for idx, entry in enumerate(entries):
                raw_job = dict(entry["job"]) if isinstance(entry.get("job"), dict) else entry.get("job")
                if isinstance(raw_job, dict) and raw_job and idx < len(saved_locs) and isinstance(saved_locs[idx], dict):
                    apply_saved_location(raw_job, saved_locs[idx])
                cleaned, code_reasons = check_job(raw_job, page_text, company["domains"], days=args.days,
                                                  board=company["board"], source=source)
                reasons = list(dict.fromkeys(code_reasons + [str(p) for p in entry.get("problems", []) if str(p).strip()]))
                if reasons:
                    held.append({"job": cleaned, "reasons": reasons})
                    continue
                if source == "workday":  # only the address in the record that was read; a repost differs by its suffix
                    cleaned["applyUrl"] = cleaned["sourceUrl"] = posting["url"]
                apply_url = cleaned["applyUrl"]
                link_key = (apply_url, source, company["board"], cleaned["employerJobId"])
                if link_key not in link_cache:
                    # A Workday page opens even for a closed job; its record was just read instead.
                    link_cache[link_key] = (True, "") if source in ("page", "workday") else check_apply_link(
                        apply_url, company["domains"], company["board"], cleaned["employerJobId"], source=source)
                ok, link_reason = link_cache[link_key]
                if not ok:
                    held.append({"job": cleaned, "reasons": [link_reason]})
                    continue
                if record_location(locations, loc_key, idx, cleaned):
                    write_json_atomic(LOCATIONS_PATH, locations)
                ready.append(cleaned)
                role = {"name": cleaned["role"], "field": cleaned["field"]}
                if role not in roles:
                    roles.append(role)
            job_reports.append({"jobId": posting["employerJobId"], "company": company["name"], "seconds": round(time.monotonic() - started, 3), "attempts": pool.attempts[attempt_start:], "tools": [{"extractor": entry.get("extractor"), "checker": entry.get("checker")} for entry in entries]})
            if state is not None:
                # Only a publishing run marks a job handled, or a preview would hide it from the next one.
                if args.publish:
                    update_page_state(seen, state, listed_url, defer=True)
                    if len(held) == held_start:
                        for index in range(ready_start, len(ready)):
                            ready_pages[index] = (company["board"], listed_url)
            if pool.exhausted():
                stopped_early = True
                break

    now = datetime.now(timezone.utc)
    # A preview, or a run cut short, keeps its cities for next time.
    if args.rotate and args.publish and next_cursor and not stopped_early:
        write_json_atomic(ROTATION_PATH, next_cursor)
    out_path = OUTPUT_DIR / f"{now.strftime('%Y%m%dT%H%M%SZ')}.json"
    report = {
        "createdAt": now.isoformat(),
        "published": args.publish,
        "stoppedEarly": stopped_early,
        "ready": ready,
        "held": held,
        "skippedCompanies": skipped,
        "aiFailures": pool.failures + failures,
        "pagesTried": pages_tried,
        "noJobLinks": no_job_links,
        "jobs": job_reports,
    }
    write_json_atomic(out_path, report)
    print(f"career pages with no job links: {len(no_job_links)} of {pages_tried}")
    print(f"wrote {out_path}: {len(ready)} ready, {len(held)} held, {len(skipped)} skipped")

    if args.publish and ready:
        outcomes = publish_jobs(ready, api, token)
        for index, (board, url) in ready_pages.items():
            related = [i for i, value in ready_pages.items() if value == (board, url)]
            accepted = {i for i in related if len([item for item in outcomes if item.get("index") == i]) == 1 and any(item.get("index") == i and item.get("outcome") in ("created", "updated", "rejected") for item in outcomes)}
            if all(i in accepted for i in related) and url not in seen[board]["seen"]:
                seen[board]["seen"].append(url)
                if url in seen[board]["deferred"]:
                    seen[board]["deferred"].remove(url)
                write_json_atomic(SEEN_PATH, seen)


if __name__ == "__main__":
    main()
