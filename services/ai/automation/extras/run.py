"""Runs the optional syllabus, paper, video and study enrichment stages."""
# Why each rule exists: docs/AUTOMATION_DECISIONS.md
import argparse
import concurrent.futures
import datetime
import json
import os
import time
import pathlib
import sys
import tempfile
from services.ai.automation.ai_runners import agy, codex, invoke
from services.ai.automation.extras.syllabus import validated_syllabus
from services.ai.automation.extras.videos import candidates, picked_videos, queries
from services.ai.automation.extras.web_videos import web_videos
from services.ai.automation.extras.paper_check import checked_papers
from services.ai.automation.extras.search import rows_for, search
from services.ai.automation.collect.site_catalogue import load_env

HERE = pathlib.Path(__file__).resolve().parents[1]

PROMPTS = {x.split("\n", 1)[0].strip(): x.split("\n", 1)[1].strip()
           for x in (HERE / "prompts/resources.md").read_text().split("\n## ")[1:]}

# A slow job gives up on its remaining extras instead of holding up the others.
TIME_LIMIT = 15 * 60
MAX_EXAMS = 3

OUTCOMES = ("found", "none_after_two_searches", "search_failed")


def paper_rows(today, facts, dropped, failures, deadline):
    """One search per exam: a notice with several exams must not share one exam's papers with the rest."""
    exams = {}
    for fact in facts:
        if fact.get("examKey"):
            exams.setdefault(fact["examKey"], []).append(fact)
    rows = []
    for group in list(exams.values())[:MAX_EXAMS]:
        about = "\nJob facts: " + json.dumps(group, ensure_ascii=False, separators=(",", ":"))
        prompt = PROMPTS["PAPERS"] + "\n\nToday: " + today + about
        check = PROMPTS["PAPERS_CHECK"] + about
        pick = PROMPTS["PAPERS_PICK"] + about
        rows += search("PAPERS", prompt, PROMPTS["PAPERS_RETRY"], check, group, dropped, failures, deadline, pick)
    return checked_papers(rows, PROMPTS["PAPERS_READ"], deadline, dropped, failures)


def process(index, bundle, today, only=None):
    posts = bundle.get("posts") or []
    dropped, failures, outcomes, papers, review = [], [], [], [], []
    facts = []
    for p in posts:
        rd = p.get("reviewedDetails") or {}
        source = bundle.get("source") or {}
        facts.append({"display_title": p.get("display_title") or rd.get("display_title") or p.get("postName"), "postName": p.get("postName"), "organization": p.get("organization") or source.get("name"), "examKey": p.get("examKey"), "qualification": p.get("qualification") or p.get("educationRequired"), "employment_type": rd.get("employment_type"), "selection_process": p.get("selection_process") or rd.get("selection_process"), "notice_url": source.get("url")})
    result = {"officialSyllabus": [], "historicalCutoffs": [], "youtubeResources": []}
    if only:
        saved = bundle.get("enrichment") or {}
        result = {name: saved.get(name) or [] for name in result}
    counts = {"syllabus": 0, "cutoffs": 0, "papers": 0, "videos": 0, "study": 0}
    job_facts = "\nJob facts: " + json.dumps(facts, ensure_ascii=False, separators=(",", ":"))
    # A job goes live with its videos, so they run before the time limit can cut them off.
    # Syllabus is first because the video search needs its topics.
    deadline = time.monotonic() + TIME_LIMIT
    for step in only or ("SYLLABUS", "VIDEOS", "STUDY", "PAPERS"):
        if time.monotonic() > deadline:
            failures.append({"bundle": index, "step": step, "error": "time limit reached", "runnerFailures": []})
            continue
        prompt = PROMPTS[step] + "\n\nToday: " + today + job_facts
        runner_failures, step_dropped = [], []
        error = None
        started = time.monotonic()
        try:
            if step == "VIDEOS":
                key = os.environ.get("YOUTUBE_API_KEY") or load_env().get("YOUTUBE_API_KEY")
                if not key:
                    raise ValueError("missing YOUTUBE_API_KEY")
                syllabus = "\nSyllabus: " + json.dumps(result["officialSyllabus"], ensure_ascii=False)
                ask = PROMPTS["VIDEO_QUERIES"] + job_facts + syllabus
                written, _ = invoke(agy, codex, ask, runner_failures)
                rows_for(written, "queries")
                asked, limited = queries(written, result["officialSyllabus"]), []
                found = candidates(asked, key, limited=limited)
                if limited:
                    found = {**web_videos(PROMPTS["VIDEO_WEB"] + job_facts, asked, runner_failures), **found}
                videos = []
                if found:
                    prompt += syllabus + "\nSearch results: " + json.dumps(list(found.values()), ensure_ascii=False)
                    value, _ = invoke(agy, codex, prompt, runner_failures)
                    picks = [{**row, **found[row["videoId"]]} for row in rows_for(value, "youtubeResources")
                             if isinstance(row, dict) and isinstance(row.get("videoId"), str) and row["videoId"] in found]
                    check = PROMPTS["VIDEO_CHECK"] + job_facts + syllabus + "\nPicks: " + json.dumps(picks, ensure_ascii=False)
                    value, _ = invoke(codex, agy, check, runner_failures)
                    videos = picked_videos(rows_for(value, "youtubeResources"), found, step_dropped)
                if limited and not videos:
                    raise RuntimeError("HTTP Error 429: YouTube search limit reached and no other video found")
                result["youtubeResources"] = videos
                counts["videos"] = len(videos)
            elif step == "SYLLABUS":
                value, _ = invoke(agy, codex, prompt, runner_failures)
                syllabus, cutoffs = validated_syllabus(value, step_dropped)
                result["officialSyllabus"] = syllabus
                result["historicalCutoffs"] = cutoffs
                counts["syllabus"], counts["cutoffs"] = len(syllabus), len(cutoffs)
            elif step == "PAPERS":
                rows = paper_rows(today, facts, step_dropped, runner_failures, deadline)
                counts["papers"] = len(rows)
                papers.extend(rows)
            else:
                check = PROMPTS[step + "_CHECK"] + job_facts + "\nResults: "
                rows = search(step, prompt, PROMPTS[step + "_RETRY"], check, facts, step_dropped, runner_failures, deadline)
                counts[step.lower()] = len(rows)
                review.extend(rows)
        except Exception as exc:
            error = str(exc)
            if step == "SYLLABUS":
                result["officialSyllabus"] = result["historicalCutoffs"] = []
            if step == "VIDEOS":
                result["youtubeResources"] = []
        dropped.extend({**row, "bundle": index} for row in step_dropped)
        # Where a cycle's hours go cannot be seen from the run as a whole.
        print(f"step {step} job {index} {time.monotonic() - started:.0f}s", file=sys.stderr, flush=True)
        count = counts[step.lower()]
        failed = error is not None or bool(runner_failures)
        if step != "SYLLABUS":
            outcome = "found" if count else "search_failed" if failed else "none_after_two_searches"
            outcomes.append({"bundle": index, "step": step, "outcome": outcome})
        if failed:
            if error is None:
                error = "runner fallback used" if count or step == "SYLLABUS" else "search failed"
            failures.append({"bundle": index, "step": step, "error": error, "runnerFailures": runner_failures})
    bundle["enrichment"] = {**(bundle.get("enrichment") or {}), **result}
    return papers, review, failures, dropped, counts, outcomes


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--jobs", required=True)
    p.add_argument("--today", required=True)
    p.add_argument("--limit", type=int)
    p.add_argument("--only", choices=["VIDEOS"], help="redo one step and keep the other results")
    a = p.parse_args()
    datetime.date.fromisoformat(a.today)
    if a.limit is not None and a.limit < 0:
        p.error("--limit must be non-negative")
    path = pathlib.Path(a.jobs)
    data = json.loads(path.read_text())
    bundles = data["bundles"][:a.limit]
    papers, study, failures, dropped, totals = [], [], [], [], {k: 0 for k in ("syllabus", "cutoffs", "papers", "videos", "study")}
    outcomes = []
    # Two at a time: each job starts model processes, and the server and the usage limits are small.
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        tasks = [pool.submit(process, i, b, a.today, [a.only] if a.only else None) for i, b in enumerate(bundles)]
        for task in tasks:
            ps, ss, fs, ds, cs, step_outcomes = task.result()
            papers.extend(ps)
            study.extend(ss)
            failures.extend(fs)
            dropped.extend(ds)
            outcomes.extend(step_outcomes)
            for key, count in cs.items():
                totals[key] += count
    unique = {}
    for paper in papers:
        unique.setdefault((paper["examKey"], paper["slug"]), paper)
    papers = list(unique.values())
    # The job file is what gets published, so it is replaced whole or not at all.
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=path.name + ".")
    try:
        with os.fdopen(fd, "w") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
            f.write("\n")
        os.chmod(tmp, path.stat().st_mode)
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)
    log_path = path.with_name(path.stem + ".resources.log.json")
    log = {"failures": failures, "droppedLinks": dropped, "outcomes": outcomes}
    if a.only and log_path.exists():
        previous = json.loads(log_path.read_text())
        # Syllabus has no outcome row, so the rerun rows are named from the request itself.
        updated = {(row.get("bundle"), a.only) for key in log for row in previous.get(key, [])}
        log = {key: [row for row in previous.get(key, []) if (row.get("bundle"), row.get("step")) not in updated]
               + rows for key, rows in log.items()}
    log_path.write_text(json.dumps(log, ensure_ascii=False, indent=2) + "\n")
    for suffix, value in (("papers", {"papers": papers, "allowEmpty": False}), ("study", study)):
        # A single-step rerun rewrites only that step's own file.
        if not a.only or a.only.lower() == suffix:
            output = path.with_name(path.stem + "." + suffix + ".json")
            output.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")
    summary = {a.only.lower(): totals[a.only.lower()]} if a.only else totals
    summary.update({outcome: sum(row["outcome"] == outcome for row in outcomes) for outcome in OUTCOMES})
    summary.update(failure_records=len(failures), dropped_links=len(dropped))
    print(" ".join(f"{key}={count}" for key, count in summary.items()))


if __name__ == "__main__":
    main()
