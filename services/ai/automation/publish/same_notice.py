"""Makes a bundle agree with the importer about which notice and which post is which."""

import collections
import re

# Some notices print the number of openings after the name: "Driver, Post-02".
COUNT = re.compile(r",\s*Post[- ]?\d+\s*$", re.IGNORECASE)


def saved_name(bundle, live):
    """The importer refuses a PDF it knows under another spelling of the recruiter."""
    pdf = bundle.get("source", {}).get("notificationPdfUrl")
    for job in live:
        source = job.get("source") or {}
        if pdf and source.get("notificationPdfUrl") == pdf and source.get("name"):
            bundle["source"]["name"] = source["name"]
            return


def base(name):
    """The name as the importer compares it across posts: brackets ignored."""
    return " ".join(re.sub(r"[^a-z0-9]+", " ", re.sub(r"\([^)]*\)", " ", name.lower())).split())


def distinct_names(posts):
    """One name in two projects is two posts. The first keeps the plain name, so it
    still matches its saved job. A dash, not brackets: the importer ignores bracketed text."""
    seen = collections.Counter()
    for post in posts:
        name = COUNT.sub("", post.get("postName") or "")
        display = (post.get("reviewedDetails") or {}).get("display_title") or ""
        project = display.split("–", 1)[1].split(",")[0].strip() if "–" in display else ""
        seen[name.lower()] += 1
        post["postName"] = f"{name} – {project}" if seen[name.lower()] > 1 and project else name
    # "Scientist (Medical)" and "Scientist (Non-Medical)" look alike to the importer.
    taken = set()
    for post in posts:
        if base(post["postName"]) in taken:
            post["postName"] = re.sub(r"\s*\(([^)]*)\)", r" – \1", post["postName"])
        taken.add(base(post["postName"]))
