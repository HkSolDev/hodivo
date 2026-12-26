"""Remembers job files that were ready but not published, so a later cycle retries them."""

import json
import os
import pathlib
import tempfile
import uuid

MAX_ATTEMPTS = 3
FILE = pathlib.Path(__file__).resolve().parents[4] / "outputs" / "pending-publish.json"


def read():
    try:
        entries = json.loads(FILE.read_text(encoding="utf-8"))
        if not isinstance(entries, dict) or any(type(n) is not int or n < 0 for n in entries.values()):
            raise ValueError("invalid pending queue")
        return entries
    except FileNotFoundError:
        return {}
    except (ValueError, RecursionError):
        FILE.replace(FILE.with_name(f"{FILE.name}.corrupt-{uuid.uuid4().hex}"))
        return {}


def write(entries):
    FILE.parent.mkdir(exist_ok=True)
    temp = tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=FILE.parent, delete=False)
    path = pathlib.Path(temp.name)
    try:
        with temp:
            temp.write(json.dumps(entries, indent=1) + "\n")
        os.replace(path, FILE)
    finally:
        path.unlink(missing_ok=True)


def add(path):
    entries = read()
    entries.setdefault(path, 0)
    write(entries)


def done(path):
    entries = read()
    if entries.pop(path, None) is not None:
        write(entries)


def take():
    entries = read()
    return [path for path, attempts in entries.items() if attempts < MAX_ATTEMPTS]


def start(path):
    """Count an attempt before processing so a crashing file cannot retry forever."""
    entries = read()
    if path not in entries or entries[path] >= MAX_ATTEMPTS:
        return False
    entries[path] += 1
    write(entries)
    return True
