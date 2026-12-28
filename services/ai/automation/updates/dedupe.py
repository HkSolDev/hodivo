"""Drops updates the site already has. A new slug alone does not make an update new."""

import posixpath
import re
from urllib.parse import urlsplit


def day(update):
    return str(update.get("officialPublishedAt") or "")[:10]


def recruitment_key(update):
    return (update.get("recruitment") or {}).get("identityKey")


# Titles of copies differ by year format, word order and "exam"; the model's recruitment keys differ far more.
def words(update):
    # "2026-27" is the 2026 cycle written long; 2025 and 2026 stay different.
    title = re.sub(r"(20\d\d)-\d\d\b", r"\1", str(update.get("title") or "").lower())
    return set(re.findall(r"[a-z0-9]+", title)) - {"exam"}


def link(update):
    """(host, path, query) without "www.", "#page=1" or a trailing slash."""
    url = urlsplit(str(update.get("officialNoticeUrl") or ""))
    return (url.netloc.lower().removeprefix("www."), url.path.rstrip("/"), url.query)


def same_link(a, b):
    first, second = link(a), link(b)
    if not first[0] or first[0] != second[0]:
        return False
    # One PDF is often served from two folders of the same site.
    name = posixpath.basename(first[1]).lower()
    # A plain name such as "writeup.pdf" repeats across notices, so it must carry a date or number.
    return first == second or (name.endswith(".pdf") and len(re.findall(r"\d", name)) >= 6
                               and name == posixpath.basename(second[1]).lower())


def same(a, b):
    if not day(a) or a.get("kind") != b.get("kind") or day(a) != day(b):
        return False
    key = recruitment_key(a)
    return bool(key and key == recruitment_key(b)) or bool(words(a) and words(a) == words(b)) or same_link(a, b)


def new_only(updates, published):
    seen, kept = list(published), []
    for update in updates:
        if not any(same(update, other) for other in seen):
            kept.append(update)
            seen.append(update)
    return kept
