"""Asks for new updates using the owner's own prompt, trends and the jobs we know."""

import json
from services.ai.automation.ai_runners import agy, codex, invoke


def find(owner_prompt, rules, today, trends, jobs, failures):
    context = {"today": today, "trends": trends, "jobs": [f"{j['postName']} | {j['organization']}" for j in jobs]}
    prompt = owner_prompt + "\n\n" + rules + "\n\nContext:\n" + json.dumps(context, ensure_ascii=False)
    before = len(failures)
    found, _ = invoke(agy, codex, prompt, failures)
    updates = [u for u in found.get("updates", []) if isinstance(u, dict) and u.get("slug")]
    # An empty list from the backup alone is not proof that nothing was published.
    if not updates and len(failures) > before:
        raise RuntimeError(f"exam update search failed: {failures[before]}")
    return updates
