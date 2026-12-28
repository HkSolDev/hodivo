"""Normalizes filled job bundles to importer supported fields."""

import re
from urllib.parse import urlparse
from services.ai.automation.collect.site_catalogue import BAD_HOSTS, is_home_page

def clean(bundle, item):
    source = bundle.setdefault("source", {})
    if not source.get("name"):
        source["name"] = item.get("facts", {}).get("organisation") or item.get("name") or "Unknown"
    if not source.get("url"):
        source["url"] = item.get("notice_url") or item.get("apply_url")
    for post in bundle.get("posts", []):
        # Students know their own relaxation; null makes matching say "verify" instead of guessing.
        post["categoryRelaxationRules"] = post["categoryRelaxationApplies"] = None
        for rule in (post.get("eligibilityRules") or {}).get("age_rules") or []:
            rule["relaxation_years"] = None
        reviewed = post.get("reviewedDetails") or {}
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
    for obj, key in [(source, k) for k in ("url", "notificationPdfUrl", "officialSiteUrl", "applyUrl")]:
        url = obj.get(key)
        host = (urlparse(url).hostname or "").lower() if isinstance(url, str) else ""
        if any(b in host for b in BAD_HOSTS):
            obj[key] = item.get("notice_url") if key != "applyUrl" else item.get("apply_url")
    # The filling model can put a front page back; the checked notice replaces it.
    for key in ("url", "notificationPdfUrl"):
        if isinstance(source.get(key), str) and is_home_page(source[key]):
            source[key] = item.get("notice_url")
