"""Asks the AI for a department logo when no job of that recruiter has one yet."""

from services.ai.automation.ai_runners import agy, codex, invoke

ASK = ("Find the official logo or emblem of this recruiter on Wikimedia: \"{}\". Search Wikipedia and Wikimedia Commons; "
       "if it was renamed, try the former name. Return the direct file link starting https://upload.wikimedia.org/ that you opened. "
       'Never use another organisation\'s logo. Return ONLY {{"logoUrl":str|null}}.')


def find_logo(organisation):
    try:
        answer, _ = invoke(agy, codex, ASK.format(organisation), [])
        return answer.get("logoUrl")
    except (RuntimeError, AttributeError):
        return None
