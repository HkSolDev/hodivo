"""Applies reviewer changes without changing the bundle shape."""

import re

def reshape(old, new):
    """A correction may change values but not turn structured data into prose or drop fields."""
    if new is None:
        return None
    if isinstance(old, dict):
        return {k: reshape(v, new[k]) if new.get(k) is not None else v for k, v in old.items()} if isinstance(new, dict) else old
    if isinstance(old, list):
        short = isinstance(new, list) and all(not isinstance(x, str) or len(x) <= 40 or any(len(str(o)) > 40 for o in old) for x in new)
        return new if short else old
    if isinstance(old, (int, float)) and not isinstance(new, (int, float)):
        return old
    return new

# A path that does not exist is ignored: a reviewer may correct fields, never invent them.
def setpath(obj, path, value):
    # Reviewers write posts[0].x, posts.0.x or drop the post prefix altogether.
    bits = re.sub(r"\[(\d+)\]", r".\1", path).split(".")
    cur = obj
    if bits[0] not in obj and len(obj.get("posts", [])) == 1:
        bits = ["posts", "0"] + bits
    for bit in bits[:-1]:
        cur = cur[int(bit)] if isinstance(cur, list) else cur[bit]
    key = int(bits[-1]) if isinstance(cur, list) else bits[-1]
    if (isinstance(cur, list) and key < len(cur)) or (isinstance(cur, dict) and key in cur):
        cur[key] = reshape(cur[key], value)
