"""Searches and validates paper and book results."""

import json
import time

from services.ai.automation.ai_runners import agy, codex, invoke, codex_medium
from services.ai.automation.extras.paper_pages import pdf_links
from services.ai.automation.extras.papers import validated_papers
from services.ai.automation.extras.study import validated_study


def rows_for(value, key):
    if not isinstance(value, dict) or not isinstance(value.get(key), list):
        raise ValueError(f"expected {key} list")
    return value[key]


def picked(rows, links):
    """A model may only choose from the links the code read off the pages, never write its own."""
    known = {link["url"] for link in links}
    return [{**row, "answerKeyUrl": row.get("answerKeyUrl") if row.get("answerKeyUrl") in known else None}
            for row in rows if isinstance(row, dict) and row.get("questionPaperUrl") in known]


def search(step, prompt, retry, check, facts, dropped, failures, deadline=float("inf"), pick=None):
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
            # Codex's pages opened from the server far more often than AGY's, so it looks first and AGY retries.
            finder = (codex, agy) if pick and request == prompt else pair
            found = invoke(*finder, request, failures)[0]
            if pick:
                links = pdf_links(rows_for(found, "pages"))
                if not links:
                    continue
                phase = "choosing"
                listed = "\nLinks: " + json.dumps(links, ensure_ascii=False)
                rows = picked(rows_for(invoke(agy, codex_medium, pick + listed, failures)[0], key), links)
                checker, evidence = (codex_medium, agy), listed + "\nResults: "
            else:
                rows, checker, evidence = rows_for(found, key), pair, ""
            if rows:
                phase = "verification"
                # A fresh session checks each result again, without the search's reasoning.
                value = invoke(*checker, check + evidence + json.dumps(rows, ensure_ascii=False), failures)[0]
                rows = rows_for(value, key)
                rows = validate(picked(rows, links) if pick else rows, facts, dropped)
        except Exception as error:
            failures.append(f"{phase}: {error}")
            continue
        if rows:
            return rows
    return []
