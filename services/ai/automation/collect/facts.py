"""Normalizes search results for collected jobs."""

import datetime
import math
import re

DATE_FACTS = ("opening_date", "last_date")
NUM_FACTS = ("vacancies", "min_age", "max_age", "general_fee")

def search_facts(lead):
    facts = {key: norm_date(lead.get(key)) for key in DATE_FACTS}
    for key in NUM_FACTS:
        number = norm_num(lead.get(key))
        facts[key] = number if key == "general_fee" or isinstance(number, int) else None
    for key in ("qualification", "organisation", "apply_method", "location"):
        value = lead.get(key)
        facts[key] = (value.strip() or None) if isinstance(value, str) else None
    status = lead.get("open_now")
    facts["open_now"] = status if isinstance(status, bool) else None
    return facts

def norm_adv(s):
    return re.sub(r"[^a-z0-9]", "", str(s or "").lower())

def norm_date(v):
    if not v or not isinstance(v, str):
        return None
    s = v.strip()
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", s):
        return None
    try:
        return datetime.date.fromisoformat(s).isoformat()
    except ValueError:
        return None

def norm_num(v):
    if v is None or isinstance(v, bool):
        return None
    if isinstance(v, int):
        return v if v >= 0 else None
    if isinstance(v, float):
        return None if v < 0 or not math.isfinite(v) else (int(v) if v.is_integer() else round(v, 2))
    s = re.sub(r"^(?:rs\.?|inr|₹)\s*|\s*/-\s*$", "", str(v).strip().lower()).replace(",", "").strip()
    if not re.fullmatch(r"\d+(?:\.\d+)?", s):
        return None
    f = float(s)
    return None if not math.isfinite(f) else (int(f) if f.is_integer() else round(f, 2))
