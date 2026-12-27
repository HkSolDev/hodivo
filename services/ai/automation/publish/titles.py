"""Keeps search titles filled and distinct: two pages with one title compete with each other in search."""

LIMIT = 60


def fit(base, suffix=""):
    room = LIMIT - len(suffix)
    if len(base) > room:
        base = base[:room + 1].rsplit(" ", 1)[0][:room].rstrip(" –-,(")
    return base + suffix


def suffixes(post):
    """What can tell two look-alike jobs apart: the project, then the closing date."""
    display = (post.get("reviewedDetails") or {}).get("display_title") or ""
    if "–" in display:
        yield " – " + display.split("–", 1)[1].split(",")[0].strip()[:30]
    closes = str(post.get("applicationLastDate") or "")[:10]
    if closes:
        yield f" – Apply by {closes}"


def who(post):
    return (str(post.get("postName")).lower(), str(post.get("organization")).lower())


def distinct_titles(posts, taken):
    """`taken` maps a lowercased live title to the job using it, so a re-run keeps its own title."""
    taken = dict(taken)
    for post in posts:
        base = post.get("seoTitle") or " ".join(
            str(x) for x in (post.get("postName"), "–", post.get("organization")) if x)
        title = fit(base)
        # Search results cut titles at about this length, so the suffix takes room from the base, not from the end.
        for suffix in suffixes(post):
            if taken.get(title.lower(), who(post)) == who(post):
                break
            title = fit(base, suffix)
        post["seoTitle"] = title
        taken[title.lower()] = who(post)
