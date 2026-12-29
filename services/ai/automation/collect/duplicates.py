"""Candidate matching, walk-in screening and lead reports."""

import datetime
import json
import re
from services.ai.automation.collect.site_catalogue import tokens
from services.ai.automation.collect.facts import norm_adv

def pick_candidates(lead, cat_toks):
    lt, ladv = tokens(f"{lead.get('name','')} {lead.get('organisation','')}"), norm_adv(lead.get("advert_no"))
    scored = []
    for c, ct, cadv in cat_toks:
        ov, adv_hit = len(lt & ct), bool(ladv and (ladv == cadv or (len(ladv) >= 4 and ladv in norm_adv(f'{c.get("postName")} {(c.get("reviewedDetails") or {}).get("advertisement_number") or ""}'))))
        if ov or adv_hit:
            scored.append((adv_hit, ov, c))
    scored.sort(key=lambda x: (-x[0], -x[1]))
    return [{"slug": c.get("slug"), "postName": c.get("postName"), "organization": c.get("organization"), "vacancies": c.get("vacancies"), "applicationLastDate": c.get("applicationLastDate")} for _, _, c in scored[:5]]

def date_forms(iso):
    d = datetime.date.fromisoformat(iso)
    out = [iso] + [f"{d.day:02d}{x}{d.month:02d}{x}{d.year}" for x in "-./"]
    for m in (d.strftime("%B"), d.strftime("%b")):
        for day in (str(d.day), f"{d.day:02d}"):
            out += [f"{day} {m} {d.year}", f"{m} {day} {d.year}", f"{day}-{m}-{d.year}"]
    return out

def past_walk_in(title, today):
    if "walk" not in title.lower():
        return False
    for day, month, year in re.findall(r"(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+),?\s+(\d{4})", title):
        try:
            if datetime.datetime.strptime(f"{day} {month[:3]} {year}", "%d %b %Y").date() < today:
                return True
        except ValueError:
            continue
    return False

def write_report(path, out):
    lines = [f"# {out['state']} — {out['today']}", "", f"Cost: ${out['cost_usd']:.5f} | Seconds: {out['seconds']:.1f} | AGY calls: {out['agy_calls']}", f"Counts: {json.dumps(out['counts'])}", ""]
    for it in out["items"]:
        nm = it.get("name") or "(untitled)"
        lines += [f"## {nm}", f"- Status: {it['status']}" + (f" ({it['reason']})" if it.get("reason") else "") + (f" [{it['timing']}]" if it.get("timing") else ""), f"- Notice: {it.get('notice_url') or 'none'}", f"- Apply ({it.get('apply_kind') or 'none'}): {it.get('apply_url') or 'none'}", f"- Location: {it.get('location') or 'not stated'}"]
        if it.get("matched_slug"):
            lines.append(f"- Matched: {it['matched_slug']}")
        conf = {k: v for k, v in (it.get("facts") or {}).items() if v is not None}
        lines.append(f"- Facts: {json.dumps(conf, ensure_ascii=False)}")
        lines.append("")
    path.write_text("\n".join(lines), encoding="utf-8")
