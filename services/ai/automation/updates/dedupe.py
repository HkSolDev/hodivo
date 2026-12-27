"""Drops updates the site already has. A new slug alone does not make an update new."""


# One recruitment, kind and day is one event, however its title or slug is worded.
def event(update):
    recruitment = update.get("recruitment") or {}
    day = str(update.get("officialPublishedAt") or "")[:10]
    key = recruitment.get("identityKey")
    return (key, update.get("kind"), day) if key and day else None


def new_only(updates, published):
    seen = {event(row) for row in published} - {None}
    kept = []
    for update in updates:
        key = event(update)
        if key not in seen:
            kept.append(update)
            seen.add(key)
    return kept
