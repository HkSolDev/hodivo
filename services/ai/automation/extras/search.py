"""Searches and validates paper and book results."""

import json
import time

from services.ai.automation.ai_runners import codex, run
from services.ai.automation.extras.papers import validated_papers
from services.ai.automation.extras.study import validated_study


def rows_for(value, key):
    if not isinstance(value, dict) or not isinstance(value.get(key), list):
        raise ValueError(f"expected {key} list")
    return value[key]


def search(step, prompt, retry, check, facts, dropped, failures, deadline=float("inf")):
    """Two tries at most. AGY is not used: run unattended it cannot open a PDF or a page."""
    key, validate = ("papers", validated_papers) if step == "PAPERS" else ("resources", validated_study)
    for request in (prompt, prompt + "\n\n" + retry):
        if time.monotonic() > deadline:
            failures.append("time limit reached")
            break
        phase = "discovery"
        try:
            rows = rows_for(run(codex, request, True), key)
            if rows:
                phase = "verification"
                # A fresh session opens each result again, without the search's reasoning.
                value = run(codex, check + json.dumps(rows, ensure_ascii=False), True)
                rows = validate(rows_for(value, key), facts, dropped)
        except Exception as error:
            failures.append(f"{phase}: {error}")
            continue
        if rows:
            return rows
    return []
