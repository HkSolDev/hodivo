"""A second model opens each official notice; an update it cannot confirm is dropped."""

import datetime
import json
from urllib.parse import urlparse
from services.ai.automation.ai_runners import agy, codex, invoke
from services.ai.automation.collect.site_catalogue import BAD_HOSTS

# The owner's prompt covers the last five days, including today.
WINDOW_DAYS = 4


def recent(update, today):
    try:
        published = datetime.date.fromisoformat(str(update.get("officialPublishedAt"))[:10])
    except ValueError:
        return False
    return 0 <= (datetime.date.fromisoformat(today) - published).days <= WINDOW_DAYS


def official_link(update):
    url = urlparse(str(update.get("officialNoticeUrl")))
    return url.scheme == "https" and not any(b in (url.hostname or "") for b in BAD_HOSTS)


def check(updates, rules, today, failures):
    if not updates:
        return [], []
    prompt = rules + "\n\nToday: " + today + "\nUpdates:\n" + json.dumps(updates, ensure_ascii=False)
    answer, _ = invoke(codex, agy, prompt, failures)
    confirmed = set(answer.get("confirmed", []))
    rejected = list(answer.get("rejected", []))
    kept = []
    for update in answer.get("updates", []):
        if update.get("slug") in confirmed and recent(update, today) and official_link(update):
            # Job links are made later from verified ids, never from a model's guess.
            kept.append({**update, "postIds": []})
        else:
            rejected.append({"slug": update.get("slug"), "reason": "not confirmed, too old or not an official link"})
    return kept, rejected
