"""Searches for new updates once across the board, then once for each trending topic."""

import concurrent.futures
import json
from services.ai.automation.ai_runners import agy, codex, invoke

# Every trend the feed keeps.
MAX_TRENDS = 15


def search(prompt):
    failures = []
    try:
        found, _ = invoke(agy, codex, prompt, failures)
    except RuntimeError:
        return [], failures
    return [u for u in found.get("updates", []) if isinstance(u, dict) and u.get("slug")], failures


def unique(updates):
    seen, kept = set(), []
    for update in updates:
        # A results page lists several recruitments, so the link alone is not the same notice.
        recruitment = (update.get("recruitment") or {}).get("identityKey")
        keys = {update["slug"], (update.get("officialNoticeUrl"), update.get("kind"), update.get("officialPublishedAt"), recruitment)}
        if not keys & seen:
            kept.append(update)
            seen |= keys
    return kept


def find(owner_prompt, rules, today, trends, jobs, failures, one_trend):
    def prompt(extra, context):
        return owner_prompt + "\n\n" + extra + "\n\nContext:\n" + json.dumps(context, ensure_ascii=False)

    # Asked all at once, the model picks a few trends and skips the rest.
    known = [f"{j['postName']} | {j['organization']}" for j in jobs]
    prompts = [prompt(rules, {"today": today, "trends": trends, "jobs": known})]
    top = sorted(trends, key=lambda t: t.get("search_volume") or 0, reverse=True)[:MAX_TRENDS]
    prompts += [prompt(one_trend, {"today": today, "trend": t}) for t in top]
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        results = list(pool.map(search, prompts))
    errors = [error for _, found_errors in results for error in found_errors]
    failures += errors
    updates = unique([u for rows, _ in results for u in rows])
    # An empty result is only proof of "nothing new" when every search worked.
    if not updates and errors:
        raise RuntimeError(f"exam update search failed: {errors[0]}")
    return updates
