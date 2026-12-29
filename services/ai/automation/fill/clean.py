"""Normalizes filled job bundles to importer supported fields."""

import re

def clean(bundle, item):
    source = bundle.setdefault("source", {})
    if not source.get("name"):
        source["name"] = item.get("facts", {}).get("organisation") or item.get("name") or "Unknown"
    source["url"] = item.get("notice_url")
    source["notificationPdfUrl"] = source["url"] if item.get("notice_pdf") else None
    source["officialSiteUrl"] = item.get("verified_site")
    source["applyUrl"] = item.get("apply_url")
    for post in bundle.get("posts", []):
        # Students know their own relaxation; null makes matching say "verify" instead of guessing.
        post["categoryRelaxationRules"] = post["categoryRelaxationApplies"] = None
        for rule in (post.get("eligibilityRules") or {}).get("age_rules") or []:
            rule["relaxation_years"] = None
        reviewed = post["reviewedDetails"] = post.get("reviewedDetails") or {}
        reviewed["apply_url"] = source["applyUrl"]
        reviewed["official_site_url"] = source["officialSiteUrl"]
        # The importer accepts only these shapes.
        for row in reviewed.get("vacancy_breakdown") or []:
            if isinstance(row, dict) and row.get("reservation_type") not in (None, "vertical", "horizontal", "total", "other"):
                row["reservation_type"] = "other"
        fees = reviewed.get("fee_rules")
        if isinstance(fees, dict):
            reviewed["fee_rules"] = [fees] if fees.get("amount") else []
        post["postName"] = re.sub(r"\s*\[Advt[^\]]*\]", "", post.get("postName") or "")
        title = post.get("seoTitle")
        if isinstance(title, str) and len(title) > 60:
            title = title[:61].rsplit(" ", 1)[0]
            post["seoTitle"] = title or post["seoTitle"][:60]
