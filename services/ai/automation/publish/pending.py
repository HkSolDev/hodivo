"""Remembers job files that were ready but not published, so a later cycle retries them."""

import contextlib
import fcntl
import json
import os
import pathlib
import tempfile
import uuid

MAX_ATTEMPTS = 3
FILE = pathlib.Path(__file__).resolve().parents[4] / "outputs" / "pending-publish.json"


@contextlib.contextmanager
def locked(file):
    """Every change reads then writes, so two processes at once would lose an entry."""
    file.parent.mkdir(exist_ok=True)
    with open(file.with_name(file.name + ".lock"), "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield


# A broken queue is set aside, not deleted, so its entries can still be recovered by hand.
def read(file=None):
    file = file or FILE
    try:
        entries = json.loads(file.read_text(encoding="utf-8"))
        if not isinstance(entries, dict) or any(type(n) is not int or n < 0 for n in entries.values()):
            raise ValueError("invalid pending queue")
        return entries
    except FileNotFoundError:
        return {}
    except (ValueError, RecursionError):
        file.replace(file.with_name(f"{file.name}.corrupt-{uuid.uuid4().hex}"))
        return {}


def write(entries, file=None):
    file = file or FILE
    file.parent.mkdir(exist_ok=True)
    # Written aside and renamed, so a killed run never leaves half a file.
    temp = tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=file.parent, delete=False)
    path = pathlib.Path(temp.name)
    try:
        with temp:
            temp.write(json.dumps(entries, indent=1) + "\n")
        os.replace(path, file)
    finally:
        path.unlink(missing_ok=True)


def add(path, file=None):
    file = file or FILE
    with locked(file):
        entries = read(file)
        entries.setdefault(path, 0)
        write(entries, file)


def done(path, file=None):
    file = file or FILE
    with locked(file):
        entries = read(file)
        if entries.pop(path, None) is not None:
            write(entries, file)


def take(file=None):
    return [path for path, attempts in read(file).items() if attempts < MAX_ATTEMPTS]


def start(path, file=None):
    """Count an attempt before processing so a crashing file cannot retry forever."""
    file = file or FILE
    with locked(file):
        entries = read(file)
        if path not in entries or entries[path] >= MAX_ATTEMPTS:
            return False
        entries[path] += 1
        write(entries, file)
        return True
