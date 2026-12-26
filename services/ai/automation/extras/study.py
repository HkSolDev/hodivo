"""Keeps only real Amazon India product pages and adds the site's affiliate tag."""

import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parents[4]
# The tag is defined once, in the site's own affiliate code.
TAG = re.search(r"AMAZON_ASSOCIATES_TAG = '([^']+)'", (ROOT / "src/lib/affiliate-recommendations.ts").read_text())[1]
PRODUCT = re.compile(r"^https://(?:www\.)?amazon\.in/(?:[^?#]*/)?dp/([A-Z0-9]{10})(?:[/?#]|$)")


def validated_study(rows, facts, dropped):
    resources = []
    for item in rows:
        url = item.get("url") if isinstance(item, dict) else None
        match = PRODUCT.match(url) if isinstance(url, str) else None
        if not match:
            dropped.append({"step": "STUDY", "url": url, "reason": "not an Amazon India product page"})
            continue
        product = "https://www.amazon.in/dp/" + match[1]
        resources.append({"examKeys": [fact.get("examKey") for fact in facts], **item, "asin": match[1],
                          "url": product, "affiliateUrl": f"{product}?tag={TAG}"})
    return resources
