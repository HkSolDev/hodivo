"""Drops updates the site already has. A new slug alone does not make an update new."""


# One recruitment, kind and day is one event, however its title or slug is worded.
def event(update):
    recruitment = update.get("recruitment") or {}
    day = str(update.get("officialPublishedAt") or "")[:10]
    key = recruitment.get("identityKey")
    return (key, update.get("kind"), day) if key and day else None


# Recruitment keys are invented by the model, so the notice link is compared as well.
def notice(update):
    url = update.get("officialNoticeUrl")
    day = str(update.get("officialPublishedAt") or "")[:10]
    return (url, update.get("kind"), day) if url and day else None


def new_only(updates, published):
    seen = {key(row) for row in published for key in (event, notice)} - {None}
    kept = []
    for update in updates:
        keys = {event(update), notice(update)} - {None}
        if not keys & seen:
            kept.append(update)
            seen |= keys
    return kept
