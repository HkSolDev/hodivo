"""Notes which known job each update belongs to; only ids from our own list are accepted."""

import json
from services.ai.automation.ai_runners import agy, codex, invoke


def relate(updates, rules, jobs, failures):
    if not updates or not jobs:
        return []
    brief = [{k: u.get(k) for k in ("slug", "title", "recruitment")} for u in updates]
    prompt = rules + "\n\nUpdates:\n" + json.dumps(brief, ensure_ascii=False) + "\nJobs:\n" + json.dumps(jobs, ensure_ascii=False)
    answer, _ = invoke(agy, codex, prompt, failures)
    names = {str(j["id"]): j["postName"] for j in jobs}
    slugs = {u["slug"] for u in updates}
    related = []
    for row in answer.get("relations", []):
        matched = [{"postId": i, "postName": names[i]} for i in map(str, row.get("jobIds") or []) if i in names]
        if row.get("slug") in slugs and matched:
            related.append({"slug": row["slug"], "jobs": matched})
    return related
