"""Searches and validates paper and book results."""

import json

from services.ai.automation.ai_runners import agy, codex, invoke, run
from services.ai.automation.extras.papers import validated_papers
from services.ai.automation.extras.study import validated_study


def rows_for(value, key):
    if not isinstance(value, dict) or not isinstance(value.get(key), list):
        raise ValueError(f"expected {key} list")
    return value[key]


def search(step, prompt, retry, study_check, facts, dropped, failures):
    for runner, request in ((agy, prompt), (codex, prompt + "\n\n" + retry)):
        phase = "discovery"
        try:
            value = run(runner, request, runner is codex)
            if step == "PAPERS":
                rows = validated_papers(rows_for(value, "papers"), facts, dropped)
            else:
                rows = rows_for(value, "resources")
                if rows:
                    phase = "verification"
                    review_failures = []
                    try:
                        value, _ = invoke(codex, agy, study_check + json.dumps(rows, ensure_ascii=False),
                                          review_failures)
                    finally:
                        failures.extend(f"verification: {error}" for error in review_failures)
                    rows = validated_study(rows_for(value, "resources"), facts, dropped)
        except Exception as error:
            failures.append(f"{phase} ({runner.__name__} search): {error}")
            continue
        if rows:
            return rows
    return []
