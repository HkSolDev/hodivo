"""Searches and validates paper and book results."""

import json
import time

from services.ai.automation.ai_runners import agy, codex, invoke
from services.ai.automation.extras.papers import validated_papers
from services.ai.automation.extras.study import validated_study


def rows_for(value, key):
    if not isinstance(value, dict) or not isinstance(value.get(key), list):
        raise ValueError(f"expected {key} list")
    return value[key]


def search(step, prompt, retry, check, facts, dropped, failures, deadline=float("inf")):
    """Two tries at most."""
    # On one test exam Codex found no papers at either effort and AGY found twenty; books still work on Codex.
    pair = (agy, codex) if step == "PAPERS" else (codex, agy)
    key, validate = ("papers", validated_papers) if step == "PAPERS" else ("resources", validated_study)
    for request in (prompt, prompt + "\n\n" + retry):
        if time.monotonic() > deadline:
            failures.append("time limit reached")
            break
        phase = "discovery"
        try:
            rows = rows_for(invoke(*pair, request, failures)[0], key)
            if rows:
                phase = "verification"
                # A fresh session opens each result again, without the search's reasoning.
                value = invoke(*pair, check + json.dumps(rows, ensure_ascii=False), failures)[0]
                rows = validate(rows_for(value, key), facts, dropped)
        except Exception as error:
            failures.append(f"{phase}: {error}")
            continue
        if rows:
            return rows
    return []
