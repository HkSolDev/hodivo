"""Runs the optional syllabus, paper, video and study enrichment stages."""
# Why each rule exists: docs/AUTOMATION_DECISIONS.md
import argparse
import concurrent.futures
import datetime
import json
import os
import pathlib
import tempfile
from services.ai.automation.ai_runners import agy, codex, invoke
from services.ai.automation.extras.syllabus import validated_syllabus
from services.ai.automation.extras.videos import candidates, picked_videos, queries
from services.ai.automation.extras.study import validated_study
from services.ai.automation.extras.papers import validated_papers, written_exam_unlikely
from services.ai.automation.collect.site_catalogue import load_env

HERE = pathlib.Path(__file__).resolve().parents[1]

PROMPTS = {x.split("\n", 1)[0].strip(): x.split("\n", 1)[1].strip()
           for x in (HERE / "prompts/resources.md").read_text().split("\n## ")[1:]}

def process(index, bundle, today, only=None):
    posts = bundle.get("posts") or []
    dropped, failures, papers, review = [], [], [], []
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
    # Syllabus runs before videos because video search needs its topics.
    for step in only or ("SYLLABUS", "PAPERS", "VIDEOS", "STUDY"):
        if step == "PAPERS" and written_exam_unlikely(facts):
            continue
        prompt = PROMPTS[step] + "\n\nToday: " + today + "\nJob facts: " + json.dumps(facts, ensure_ascii=False, separators=(",", ":"))
        runner_failures = []
        try:
            if step == "VIDEOS":
                key = os.environ.get("YOUTUBE_API_KEY") or load_env().get("YOUTUBE_API_KEY")
                if not key:
                    raise ValueError("missing YOUTUBE_API_KEY")
                ask = PROMPTS["VIDEO_QUERIES"] + "\nJob facts: " + json.dumps(facts, ensure_ascii=False) + "\nSyllabus: " + json.dumps(result["officialSyllabus"], ensure_ascii=False)
                written, _ = invoke(agy, codex, ask, runner_failures)
                found = candidates(queries(written, result["officialSyllabus"]), key)
                prompt += "\nSyllabus: " + json.dumps(result["officialSyllabus"], ensure_ascii=False) + "\nSearch results: " + json.dumps(list(found.values()), ensure_ascii=False)
            value, _ = invoke(agy, codex, prompt, runner_failures)
            if step == "VIDEOS":
                check = PROMPTS["VIDEO_CHECK"] + "\nJob facts: " + json.dumps(facts, ensure_ascii=False) + "\nSyllabus: " + json.dumps(result["officialSyllabus"], ensure_ascii=False) + "\nPicks: " + json.dumps([{**row, **found[row["videoId"]]} for row in value.get("youtubeResources", []) if isinstance(row, dict) and isinstance(row.get("videoId"), str) and row["videoId"] in found], ensure_ascii=False)
                value, _ = invoke(codex, agy, check, runner_failures)
            if step == "STUDY" and isinstance(value, dict) and value.get("resources"):
                check = PROMPTS["STUDY_CHECK"] + "\nJob facts: " + json.dumps(facts, ensure_ascii=False) + "\nProducts: " + json.dumps(value["resources"], ensure_ascii=False)
                value, _ = invoke(codex, agy, check, runner_failures)
            if step == "SYLLABUS":
                syllabus, cutoffs = validated_syllabus(value, dropped)
                result["officialSyllabus"] = syllabus
                result["historicalCutoffs"] = cutoffs
                counts["syllabus"], counts["cutoffs"] = len(result["officialSyllabus"]), len(result["historicalCutoffs"])
                if runner_failures:
                    failures.append({"bundle": index, "step": step, "error": "runner fallback used", "runnerFailures": runner_failures})
            elif step == "PAPERS":
                rows = value.get("papers", []) if isinstance(value, dict) else None
                if not isinstance(rows, list):
                    raise ValueError("expected papers list")
                papers.extend(validated_papers(rows, facts, dropped))
                counts["papers"] = len(papers)
                if runner_failures:
                    failures.append({"bundle": index, "step": step, "error": "runner fallback used", "runnerFailures": runner_failures})
            elif step == "VIDEOS":
                rows = value.get("youtubeResources", []) if isinstance(value, dict) else None
                if not isinstance(rows, list):
                    raise ValueError("expected youtubeResources list")
                result["youtubeResources"] = picked_videos(rows, found, dropped)
                counts["videos"] = len(result["youtubeResources"])
                if runner_failures:
                    failures.append({"bundle": index, "step": step, "error": "runner fallback used", "runnerFailures": runner_failures})
            else:
                rows = value.get("resources", []) if isinstance(value, dict) else None
                if not isinstance(rows, list):
                    raise ValueError("expected resources list")
                review.extend(validated_study(rows, facts, dropped))
                counts["study"] = len(review)
                if runner_failures:
                    failures.append({"bundle": index, "step": step, "error": "runner fallback used", "runnerFailures": runner_failures})
        except Exception as e:
            failures.append({"bundle": index, "step": step, "error": str(e), "runnerFailures": runner_failures})
            if step == "SYLLABUS":
                result["officialSyllabus"] = result["historicalCutoffs"] = []
            if step == "VIDEOS":
                result["youtubeResources"] = []
            if step == "PAPERS":
                papers.clear()
            if step == "STUDY":
                review.clear()
    bundle["enrichment"] = {**(bundle.get("enrichment") or {}), **result}
    return papers, review, failures, dropped, counts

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
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        tasks = [pool.submit(process, i, b, a.today, [a.only] if a.only else None) for i, b in enumerate(bundles)]
        for task in tasks:
            ps, ss, fs, ds, cs = task.result()
            papers.extend(ps)
            study.extend(ss)
            failures.extend(fs)
            dropped.extend(ds)
            for key, count in cs.items():
                totals[key] += count
    unique = {}
    for paper in papers:
        unique.setdefault((paper["examKey"], paper["slug"]), paper)
    papers = list(unique.values())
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
    if a.only:
        # The papers, study and log files belong to steps that did not run.
        print(f"videos={totals['videos']} failure_records={len(failures)}")
        return
    for suffix, value in (("papers", {"papers": papers, "allowEmpty": False}), ("study", study), ("resources.log", {"failures": failures, "droppedLinks": dropped})):
        output = path.with_name(path.stem + "." + suffix + ".json")
        output.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")
    print(" ".join(f"{k}={v}" for k, v in totals.items()) + f" failure_records={len(failures)} dropped_links={len(dropped)}")


if __name__ == "__main__":
    main()
