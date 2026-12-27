"""Asks the AI for a department logo when no job of that recruiter has one yet."""

from services.ai.automation.ai_runners import agy, codex, invoke

ASK = ("Find the official logo or emblem of this recruiter: \"{}\". Look in this order and stop at the first you can open: "
       "1. Wikipedia and Wikimedia Commons (try the former name if it was renamed); 2. the recruiter's own official website, "
       "or its parent department's; 3. a general web and image search, Pinterest included. Return the direct link to the "
       "image file itself, https only, not the page around it. It must clearly be this recruiter's: check the name on the image "
       "or beside it. Never use another organisation's logo. If unsure return null. Return ONLY {{\"logoUrl\":str|null}}.")


def find_logo(organisation):
    failures = []
    try:
        answer, _ = invoke(agy, codex, ASK.format(organisation), failures)
        return answer.get("logoUrl")
    except (RuntimeError, AttributeError):
        print(f"logo search failed for {organisation}: {'; '.join(failures)[:200]}")
        return None
