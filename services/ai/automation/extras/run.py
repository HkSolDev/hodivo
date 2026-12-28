"""Runs the optional syllabus, paper and study enrichment stages."""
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
from services.ai.automation.extras.paper_check import checked_papers
from services.ai.automation.extras.search import rows_for, search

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


def process(index, bundle, today, steps=("SYLLABUS", "STUDY", "PAPERS")):
    posts = bundle.get("posts") or []
    dropped, failures, outcomes, papers, review = [], [], [], [], []
    facts = []
    for p in posts:
        rd = p.get("reviewedDetails") or {}
        source = bundle.get("source") or {}
        facts.append({"display_title": p.get("display_title") or rd.get("display_title") or p.get("postName"), "postName": p.get("postName"), "organization": p.get("organization") or source.get("name"), "examKey": p.get("examKey"), "qualification": p.get("qualification") or p.get("educationRequired"), "employment_type": rd.get("employment_type"), "selection_process": p.get("selection_process") or rd.get("selection_process"), "notice_url": source.get("url")})
    result = {"officialSyllabus": [], "historicalCutoffs": []}
    counts = {"syllabus": 0, "cutoffs": 0, "papers": 0, "study": 0}
    job_facts = "\nJob facts: " + json.dumps(facts, ensure_ascii=False, separators=(",", ":"))
    deadline = time.monotonic() + TIME_LIMIT
    for step in steps:
        if time.monotonic() > deadline:
            failures.append({"bundle": index, "step": step, "error": "time limit reached", "runnerFailures": []})
            continue
        prompt = PROMPTS[step] + "\n\nToday: " + today + job_facts
        runner_failures, step_dropped = [], []
        error = None
        started = time.monotonic()
        try:
            if step == "SYLLABUS":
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
    a = p.parse_args()
    datetime.date.fromisoformat(a.today)
    if a.limit is not None and a.limit < 0:
        p.error("--limit must be non-negative")
    path = pathlib.Path(a.jobs)
    data = json.loads(path.read_text())
    bundles = data["bundles"][:a.limit]
    papers, study, failures, dropped, totals = [], [], [], [], {k: 0 for k in ("syllabus", "cutoffs", "papers", "study")}
    outcomes = []
    # Two at a time: each job starts model processes, and the server and the usage limits are small.
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        tasks = [pool.submit(process, i, b, a.today) for i, b in enumerate(bundles)]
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
    log_path.write_text(json.dumps(log, ensure_ascii=False, indent=2) + "\n")
    for suffix, value in (("papers", {"papers": papers, "allowEmpty": False}), ("study", study)):
        output = path.with_name(path.stem + "." + suffix + ".json")
        output.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")
    summary = totals
    summary.update({outcome: sum(row["outcome"] == outcome for row in outcomes) for outcome in OUTCOMES})
    summary.update(failure_records=len(failures), dropped_links=len(dropped))
    print(" ".join(f"{key}={count}" for key, count in summary.items()))


if __name__ == "__main__":
    main()
