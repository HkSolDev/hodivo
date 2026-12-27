"""Turns recommended products into Amazon India links with the site's affiliate tag."""

import pathlib
import re
from urllib.parse import quote

ROOT = pathlib.Path(__file__).resolve().parents[4]
# The tag is defined once, in the site's own affiliate code.
TAG = re.search(r"AMAZON_ASSOCIATES_TAG = '([^']+)'", (ROOT / "src/lib/affiliate-recommendations.ts").read_text())[1]
PRODUCT = re.compile(r"^https://(?:www\.)?amazon\.in/(?:[^?#]*/)?dp/([A-Z0-9]{10})(?:[/?#]|$)")


def validated_study(rows, facts, dropped):
    resources = []
    for item in rows:
        item = item if isinstance(item, dict) else {}
        url = item.get("url")
        match = PRODUCT.match(url) if isinstance(url, str) else None
        if match:
            asin, query, link = match[1], None, f"https://www.amazon.in/dp/{match[1]}"
            tagged = f"{link}?tag={TAG}"
        else:
            # Without a product page, only a product somebody recommends is worth a search link.
            title = " ".join(str(item.get("title") or "").split())
            if not title or not item.get("recommendedBy"):
                dropped.append({"step": "STUDY", "url": url, "reason": "no product page and no named recommendation"})
                continue
            asin, query = None, " ".join(f"{title} {item.get('author') or ''}".split())[:150]
            link = f"https://www.amazon.in/s?k={quote(query)}"
            tagged = f"{link}&tag={TAG}"
        resources.append({"examKeys": [fact.get("examKey") for fact in facts], **item,
                          "asin": asin, "searchQuery": query, "url": link, "affiliateUrl": tagged})
    return resources
