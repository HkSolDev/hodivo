"""Searches and validates paper and book results."""

import json

from services.ai.automation.ai_runners import agy, codex, invoke, run
from services.ai.automation.extras.papers import validated_papers
from services.ai.automation.extras.study import validated_study


def rows_for(value, key):
    if not isinstance(value, dict) or not isinstance(value.get(key), list):
        raise ValueError(f"expected {key} list")
    return value[key]


def search(step, prompt, retry, check, facts, dropped, failures):
    """Two searches at most. What one model finds, the other has to open and confirm."""
    key, validate = ("papers", validated_papers) if step == "PAPERS" else ("resources", validated_study)
    for runner, other, request in ((agy, codex, prompt), (codex, agy, prompt + "\n\n" + retry)):
        phase = "discovery"
        try:
            rows = rows_for(run(runner, request, runner is codex), key)
            if rows:
                phase = "verification"
                review_failures = []
                try:
                    # Never falls back to the finder: a model must not confirm its own results.
                    value, _ = invoke(other, other, check + json.dumps(rows, ensure_ascii=False), review_failures)
                finally:
                    failures.extend(f"verification: {error}" for error in review_failures)
                rows = validate(rows_for(value, key), facts, dropped)
        except Exception as error:
            failures.append(f"{phase} ({runner.__name__} search): {error}")
            continue
        if rows:
            return rows
    return []
