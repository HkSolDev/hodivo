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

# Reviewers write posts[0].x, posts.0.x or drop the post prefix altogether.
def bits_of(obj, path):
    bits = re.sub(r"\[(\d+)\]", r".\1", str(path)).removeprefix("bundle.").split(".")
    if bits[0] not in obj and len(obj.get("posts", [])) == 1:
        bits = ["posts", "0"] + bits
    return bits


# A path that does not exist is ignored: a reviewer may correct fields, never invent them.
def setpath(obj, path, value):
    """True when the field now holds the reviewer's value, False when the correction was refused."""
    bits = bits_of(obj, path)
    cur = obj
    for bit in bits[:-1]:
        cur = cur[int(bit)] if isinstance(cur, list) else cur[bit]
    key = int(bits[-1]) if isinstance(cur, list) else bits[-1]
    if not ((isinstance(cur, list) and key < len(cur)) or (isinstance(cur, dict) and key in cur)):
        return False
    old = cur[key]
    cur[key] = reshape(old, value)
    if isinstance(old, dict) and isinstance(value, dict):
        # One refused field leaves its disputed value in place, so the whole correction fails.
        known = [k for k in value if k in old]
        return bool(known) and all(cur[key][k] == value[k] for k in known)
    return cur[key] == value
