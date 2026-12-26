# Syllabus runs before videos: the video search needs its topics.
# Why each rule exists: docs/AUTOMATION_DECISIONS.md
import argparse, concurrent.futures, datetime, importlib.util, json, os, pathlib, re, tempfile
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlparse, urlunparse
from urllib.request import Request, urlopen

HERE = pathlib.Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("enrich_jobs", HERE / "enrich_jobs.py")
enrich = importlib.util.module_from_spec(spec); spec.loader.exec_module(enrich)
PROMPTS = {x.split("\n", 1)[0].strip(): x.split("\n", 1)[1].strip()
           for x in (HERE / "prompts/resources.md").read_text().split("\n## ")[1:]}

def https(url):
    return isinstance(url, str) and urlparse(url).scheme == "https" and bool(urlparse(url).hostname)

def search_page(url):
    p = urlparse(url)
    return bool(re.search(r"/(?:search|s)(?:/|$)|\b(?:q|query|search)=", p.path + "?" + p.query, re.I))

def pdf(url):
    if not https(url): return False
    try:
        with urlopen(Request(url, headers={"Range": "bytes=0-7", "User-Agent": "Mozilla/5.0"}), timeout=15) as r:
            return https(r.geturl()) and r.status in (200, 206) and r.read(8).startswith(b"%PDF-")
    except (HTTPError, URLError, TimeoutError, OSError): return False

# Models invent video and PDF links; only links that really answer are kept.
def youtube(item):
    u = item.get("url")
    host = (urlparse(u).hostname or "").lower() if isinstance(u, str) else ""
    if not https(u) or not (host.endswith(".youtube.com") or host in ("youtube.com", "youtu.be", "www.youtu.be")): return None
    api = "https://www.youtube.com/oembed?" + urlencode({"format": "json", "url": u})
    try:
        with urlopen(api, timeout=15) as r:
            if r.status != 200 or not https(r.geturl()): return None
            title = json.loads(r.read().decode()).get("title")
        return {"url": u, "title": title, "channel": item.get("channel"), "topic": item.get("topic")} if isinstance(title, str) and title else None
    except (HTTPError, URLError, TimeoutError, OSError, ValueError, AttributeError): return None

def study_link(item):
    u = item.get("url"); p = urlparse(u) if isinstance(u, str) else None
    if not p or not https(u) or search_page(u): return None
    clean = urlunparse(p._replace(query=""))
    try:
        with urlopen(Request(clean, headers={"Range": "bytes=0-0", "User-Agent": "Mozilla/5.0"}), timeout=15) as r:
            final = r.geturl()
            return {**item, "url": urlunparse(urlparse(final)._replace(query=""))} if r.status not in (404, 410) and https(final) and not search_page(final) else None
    except HTTPError as e: return {**item, "url": urlunparse(urlparse(e.geturl())._replace(query=""))} if e.code not in (404, 410) and https(e.geturl()) and not search_page(e.geturl()) else None
    except (URLError, TimeoutError, OSError): return None

def slug(*parts):
    return re.sub(r"-+", "-", "-".join(re.sub(r"[^a-z0-9]+", "-", str(x or "").lower()).strip("-") for x in parts if x)).strip("-")[:100]

def process(index, bundle, today):
    posts = bundle.get("posts") or []; dropped, failures, papers, review, seen = [], [], [], [], set()
    facts = []
    for p in posts:
        rd = p.get("reviewedDetails") or {}; source = bundle.get("source") or {}
        facts.append({"display_title": p.get("display_title") or rd.get("display_title") or p.get("postName"), "postName": p.get("postName"), "organization": p.get("organization") or source.get("name"), "examKey": p.get("examKey"), "qualification": p.get("qualification") or p.get("educationRequired"), "selection_process": p.get("selection_process") or rd.get("selection_process"), "notice_url": source.get("url")})
    result = {"officialSyllabus": [], "historicalCutoffs": [], "youtubeResources": []}
    counts = {"syllabus": 0, "cutoffs": 0, "papers": 0, "videos": 0, "study": 0}
    for step in ("SYLLABUS", "PAPERS", "VIDEOS", "STUDY"):
        prompt = PROMPTS[step] + "\n\nToday: " + today + "\nJob facts: " + json.dumps(facts, ensure_ascii=False, separators=(",", ":"))
        if step == "VIDEOS": prompt += "\nSyllabus found: " + json.dumps(result["officialSyllabus"], ensure_ascii=False)
        try:
            runner_failures = []
            value, _ = enrich.invoke(enrich.agy, enrich.codex, prompt, runner_failures)
            if step == "SYLLABUS":
                if not isinstance(value, dict): raise ValueError("expected object")
                result["officialSyllabus"] = value.get("officialSyllabus", [])
                cuts = value.get("historicalCutoffs", [])
                if not isinstance(result["officialSyllabus"], list) or not isinstance(cuts, list): raise ValueError("expected syllabus and cutoff lists")
                result["historicalCutoffs"] = [x for x in cuts if isinstance(x, dict) and x.get("sourceUrl")]
                dropped.extend({"step": step, "url": x.get("sourceUrl") if isinstance(x, dict) else None, "reason": "cutoff missing sourceUrl"} for x in cuts if not isinstance(x, dict) or not x.get("sourceUrl"))
                counts["syllabus"], counts["cutoffs"] = len(result["officialSyllabus"]), len(result["historicalCutoffs"])
                if runner_failures: failures.append({"bundle": index, "step": step, "error": "runner fallback used", "runnerFailures": runner_failures})
            elif step == "PAPERS":
                rows = value.get("papers", []) if isinstance(value, dict) else None
                if not isinstance(rows, list): raise ValueError("expected papers list")
                for x in rows:
                    if not isinstance(x, dict) or not pdf(x.get("questionPaperUrl")):
                        dropped.append({"step": step, "url": x.get("questionPaperUrl") if isinstance(x, dict) else None, "reason": "question paper is not an HTTPS PDF"}); continue
                    year = x.get("year"); title = x.get("title")
                    if not isinstance(year, int) or isinstance(year, bool) or not isinstance(title, str) or not title: dropped.append({"step": step, "url": x.get("questionPaperUrl"), "reason": "invalid year or title"}); continue
                    answer = x.get("answerKeyUrl")
                    if answer and not pdf(answer): dropped.append({"step": step, "url": answer, "reason": "answer key is not an HTTPS PDF"}); answer = None
                    stage, language = x.get("stageOrPaper"), x.get("language")
                    for f in facts:
                        key = f.get("examKey"); name = f.get("display_title") or f.get("organization") or f.get("postName")
                        if not key or not name: dropped.append({"step": step, "url": x.get("questionPaperUrl"), "reason": "post lacks examKey or examName"}); continue
                        if (key, slug(key, year, stage, language)) in seen: continue
                        seen.add((key, slug(key, year, stage, language)))
                        papers.append({"examKey": key, "slug": slug(key, year, stage, language), "examName": name, "title": title, "seoTitle": title[:60], "year": year, "stageOrPaper": stage, "language": language, "questionPaperOfficialUrl": x["questionPaperUrl"], "questionPaperReaderUrl": None, "answerKeyOfficialUrl": answer, "answerKeyReaderUrl": None, "answerKeyStatus": "NONE" if not answer else "FINAL" if re.search(r"\bfinal\b", title, re.I) else "PROVISIONAL", "isPublished": True})
                counts["papers"] = len(papers)
                if runner_failures: failures.append({"bundle": index, "step": step, "error": "runner fallback used", "runnerFailures": runner_failures})
            elif step == "VIDEOS":
                rows = value.get("youtubeResources", []) if isinstance(value, dict) else None
                if not isinstance(rows, list): raise ValueError("expected youtubeResources list")
                for x in rows:
                    valid = youtube(x) if isinstance(x, dict) else None
                    if valid: result["youtubeResources"].append(valid)
                    else: dropped.append({"step": step, "url": x.get("url") if isinstance(x, dict) else None, "reason": "YouTube oEmbed validation failed"})
                counts["videos"] = len(result["youtubeResources"])
                if runner_failures: failures.append({"bundle": index, "step": step, "error": "runner fallback used", "runnerFailures": runner_failures})
            else:
                rows = value.get("resources", []) if isinstance(value, dict) else None
                if not isinstance(rows, list): raise ValueError("expected resources list")
                for x in rows:
                    valid = study_link(x) if isinstance(x, dict) else None
                    if valid: review.append({"examKeys": [f.get("examKey") for f in facts], **valid})
                    else: dropped.append({"step": step, "url": x.get("url") if isinstance(x, dict) else None, "reason": "study URL failed HTTPS/search/status check"})
                counts["study"] = len(review)
                if runner_failures: failures.append({"bundle": index, "step": step, "error": "runner fallback used", "runnerFailures": runner_failures})
        except Exception as e:
            failures.append({"bundle": index, "step": step, "error": str(e), "runnerFailures": runner_failures})
            if step == "SYLLABUS": result["officialSyllabus"] = result["historicalCutoffs"] = []
            if step == "VIDEOS": result["youtubeResources"] = []
            if step == "PAPERS": papers.clear()
            if step == "STUDY": review.clear()
    bundle["enrichment"] = {**(bundle.get("enrichment") or {}), **result}
    return papers, review, failures, dropped, counts

def main():
    p = argparse.ArgumentParser(); p.add_argument("--jobs", required=True); p.add_argument("--today", required=True); p.add_argument("--limit", type=int)
    a = p.parse_args(); datetime.date.fromisoformat(a.today)
    if a.limit is not None and a.limit < 0: p.error("--limit must be non-negative")
    path = pathlib.Path(a.jobs); data = json.loads(path.read_text()); bundles = data["bundles"][:a.limit]
    papers, study, failures, dropped, totals = [], [], [], [], {k: 0 for k in ("syllabus", "cutoffs", "papers", "videos", "study")}
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        tasks = [pool.submit(process, i, b, a.today) for i, b in enumerate(bundles)]
        for task in tasks:
            ps, ss, fs, ds, cs = task.result(); papers.extend(ps); study.extend(ss); failures.extend(fs); dropped.extend(ds)
            for k, n in cs.items(): totals[k] += n
    unique = {}
    for paper in papers: unique.setdefault((paper["examKey"], paper["slug"]), paper)
    papers = list(unique.values())
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=path.name + ".")
    try:
        with os.fdopen(fd, "w") as f: json.dump(data, f, ensure_ascii=False, indent=2); f.write("\n")
        os.chmod(tmp, path.stat().st_mode); os.replace(tmp, path)
    finally:
        if os.path.exists(tmp): os.unlink(tmp)
    for suffix, value in (("papers", {"papers": papers, "allowEmpty": False}), ("study", study), ("resources.log", {"failures": failures, "droppedLinks": dropped})):
        path.with_name(path.stem + "." + suffix + ".json").write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")
    print(" ".join(f"{k}={v}" for k, v in totals.items()) + f" failure_records={len(failures)} dropped_links={len(dropped)}")

if __name__ == "__main__": main()
