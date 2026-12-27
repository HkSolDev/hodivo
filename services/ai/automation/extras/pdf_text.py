"""The text of a PDF's first pages, read under hard limits: the file is from a stranger."""

import pathlib
import shutil
import subprocess

# A few hundred kilobytes can unpack into gigabytes of text, on the server that runs everything else.
LIMITS = ("--as=1073741824", "--fsize=5242880", "--cpu=30")
# Scanned question papers run to 17 MB.
MAX_PDF = 40 * 1024 * 1024
# Aggregators put a blank page and an advert before the paper itself.
PAGES = "4"


def limited(command):
    """prlimit is Linux only; the worker runs on Linux."""
    return ["prlimit", *LIMITS, "--", *command] if shutil.which("prlimit") else command


def pdf_text(pdf, max_chars):
    """None when the PDF is damaged, locked or over a limit; "" when it is only scanned pages."""
    out = pathlib.Path(pdf).with_suffix(".txt")
    done = subprocess.run(limited(["pdftotext", "-l", PAGES, str(pdf), str(out)]), capture_output=True, timeout=60)
    if done.returncode or not out.exists():
        return None
    with out.open(encoding="utf-8", errors="replace") as text:
        return text.read(max_chars).strip()
