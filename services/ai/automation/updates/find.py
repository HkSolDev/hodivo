"""Asks for new updates using the owner's own prompt, trends and the jobs we know."""

import json
from services.ai.automation.ai_runners import agy, codex, invoke


def find(owner_prompt, rules, today, trends, jobs, failures):
    context = {"today": today, "trends": trends, "jobs": [f"{j['postName']} | {j['organization']}" for j in jobs]}
    prompt = owner_prompt + "\n\n" + rules + "\n\nContext:\n" + json.dumps(context, ensure_ascii=False)
    found, _ = invoke(agy, codex, prompt, failures)
    return [u for u in found.get("updates", []) if isinstance(u, dict) and u.get("slug")]
