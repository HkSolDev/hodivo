"""A second model opens each official notice; an update it cannot confirm is dropped."""

import datetime
import json
from urllib.parse import urlparse

from services.ai.automation.ai_runners import agy, codex, invoke
from services.ai.automation.collect.public_fetch import fetch
from services.ai.automation.collect.site_catalogue import BAD_HOSTS
from services.ai.automation.extras.pdf_text import MAX_PDF

# The owner's prompt covers the last five days, including today.
WINDOW_DAYS = 4
BATCH = 8
HOME_PATHS = ("", "/index.html", "/index.php", "/index.aspx", "/default.aspx", "/home")
# The checker returns shortened copies, and the importer refuses an update without these.
IDENTITY = ("recruitment", "recruitmentIdentityConfirmed", "sourceItemKey", "scope", "stage", "publicationStatus",
            "verifiedAt", "seoTitle", "supersedesUpdateId")


def recent(update, today):
    try:
        published = datetime.date.fromisoformat(str(update.get("officialPublishedAt"))[:10])
    except ValueError:
        return False
    return 0 <= (datetime.date.fromisoformat(today) - published).days <= WINDOW_DAYS


def official_link(update):
    url = urlparse(str(update.get("officialNoticeUrl")))
    # A home page does not show the reader the notice.
    if url.path.lower().rstrip("/") in HOME_PATHS:
        return False
    return url.scheme == "https" and not any(b in (url.hostname or "") for b in BAD_HOSTS)


def dead(update):
    """A model can confirm a link it never opened. A refusal or timeout proves nothing: some sites refuse bots."""
    url, statuses = update.get("officialNoticeUrl"), []
    if fetch(url, max_bytes=MAX_PDF, statuses=statuses) or not statuses:
        return False
    return statuses[-1] in (404, 410) or (statuses[-1] == 403 and urlparse(url).path.endswith("/"))


def check(updates, rules, today, failures):
    if not updates:
        return [], []
    rejected, checked, answered = [], [], 0
    # A long list does not finish inside one runner's time limit.
    for start in range(0, len(updates), BATCH):
        batch = updates[start:start + BATCH]
        prompt = rules + "\n\nToday: " + today + "\nUpdates:\n" + json.dumps(batch, ensure_ascii=False)
        try:
            answer, _ = invoke(codex, agy, prompt, failures)
        except RuntimeError as error:
            failures.append(f"check: {error}")
            continue
        answered += 1
        rejected += answer.get("rejected", [])
        # A slug is only confirmed by the answer to the batch that held it.
        originals = {u["slug"]: u for u in batch}
        confirmed = set(answer.get("confirmed", [])) & set(originals)
        for update in answer.get("updates", []):
            if update.get("slug") not in confirmed:
                rejected.append({"slug": update.get("slug"), "reason": "not confirmed"})
                continue
            original = originals[update["slug"]]
            checked.append({**{k: original[k] for k in IDENTITY if k in original}, **update})
    if not answered:
        raise RuntimeError("exam update check failed for every batch")
    kept = []
    for update in checked:
        if not (recent(update, today) and official_link(update)):
            rejected.append({"slug": update.get("slug"), "reason": "too old or not an official link"})
        elif dead(update):
            rejected.append({"slug": update.get("slug"), "reason": "the notice link is dead"})
        else:
            # Job links are made later from verified ids, never from a model's guess.
            kept.append({**update, "postIds": []})
    return kept, rejected
