"""Remembers job files that were ready but not published, so a later cycle retries them."""

import json
import pathlib

MAX_ATTEMPTS = 3
FILE = pathlib.Path(__file__).resolve().parents[4] / "outputs" / "pending-publish.json"


def read():
    try:
        return dict(json.loads(FILE.read_text()))
    except (OSError, ValueError, TypeError):
        return {}


def write(entries):
    FILE.parent.mkdir(exist_ok=True)
    FILE.write_text(json.dumps(entries, indent=1) + "\n")


def add(path):
    entries = read()
    entries.setdefault(path, 0)
    write(entries)


def done(path):
    entries = read()
    if entries.pop(path, None) is not None:
        write(entries)


def take():
    """Paths to retry now; counting the attempt first means a crashing file cannot loop forever."""
    entries = read()
    due = [path for path, attempts in entries.items() if attempts < MAX_ATTEMPTS]
    for path in due:
        entries[path] += 1
    write(entries)
    return due
