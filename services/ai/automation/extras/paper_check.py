"""Code opens each chosen PDF and shows a model what is inside; code then decides whether the paper stays."""

import concurrent.futures
import pathlib
import subprocess
import tempfile
import time

from services.ai.automation.ai_runners import agy_low, blocked, codex, invoke, run
from services.ai.automation.collect.public_fetch import fetch

# Scanned question papers run to 17 MB.
MAX_PDF = 40 * 1024 * 1024
MAX_TEXT = 4_000
# Aggregators put a blank page and an advert before the paper itself.
TEXT_PAGES = "4"
# Fewer characters than this is a scan: a scanned page still yields a stray mark or two.
MIN_TEXT = 100


def tool(command, **kwargs):
    return subprocess.run(command, capture_output=True, timeout=60, **kwargs)


def evidence(url, folder):
    """("text", str), ("image", path) or None when the PDF cannot be opened or read."""
    got = fetch(url, max_bytes=MAX_PDF)
    if not got or not got[1].startswith(b"%PDF-"):
        return None
    pdf = pathlib.Path(folder) / "paper.pdf"
    pdf.write_bytes(got[1])
    done = tool(["pdftotext", "-l", TEXT_PAGES, str(pdf), "-"])
    if done.returncode:
        return None
    text = done.stdout.decode("utf-8", "replace").strip()
    if len(text) >= MIN_TEXT:
        return "text", text[:MAX_TEXT]
    if tool(["pdftoppm", "-f", "1", "-l", "1", "-r", "60", "-jpeg", "-singlefile", str(pdf), str(pdf.with_name("page"))]).returncode:
        return None
    return "image", pdf.with_name("page.jpg")


def read_image(prompt, image, failures):
    # Kiro cannot be given a file, so a picture has two readers.
    def codex_image(text, out):
        command = codex(text, out)
        return command[:-1] + ["-i", str(image), "--", command[-1]]

    for runner in (agy_low, codex_image):
        if blocked(runner.__name__):
            continue
        ask = prompt + (f"\nUse read_file to open this image: {image}" if runner is agy_low else "\nThe picture is attached.")
        try:
            return run(runner, ask, runner is codex_image, cwd=image.parent)
        except RuntimeError as error:
            failures.append(str(error))
    return None


def verdict(answer, year):
    """confirmed, wrong or unchecked. Unknown is never turned into a yes or a no."""
    if not isinstance(answer, dict):
        return "unchecked"
    same, printed = answer.get("sameExam"), answer.get("yearPrinted")
    if same is False or (isinstance(printed, int) and printed != year):
        return "wrong"
    return "confirmed" if same is True and printed == year else "unchecked"


def check_paper(row, ask, deadline, failures):
    if time.monotonic() > deadline:
        return "unchecked"
    url = row.get("questionPaperReaderUrl") or row.get("questionPaperOfficialUrl")
    # AGY is a snap with a private /tmp, so the picture it reads has to sit under the home folder.
    with tempfile.TemporaryDirectory(prefix="hodivo-paper-", dir=pathlib.Path.home()) as folder:
        try:
            found = evidence(url, folder)
            if not found:
                return "unchecked"
            prompt = ask + "\nExam: " + str(row.get("examName"))
            if found[0] == "text":
                answer = invoke(agy_low, codex, prompt + "\nPDF text:\n" + found[1], failures)[0]
            else:
                answer = read_image(prompt, found[1], failures)
        except (OSError, RuntimeError, subprocess.SubprocessError) as error:
            failures.append(f"paper check: {error}")
            return "unchecked"
    return verdict(answer, row.get("year"))


def checked_papers(rows, ask, deadline, dropped, failures):
    """Drops a paper only when its own pages show another exam or year."""
    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        verdicts = list(pool.map(lambda row: check_paper(row, ask, deadline, failures), rows))
    kept = []
    for row, result in zip(rows, verdicts):
        if result == "wrong":
            dropped.append({"step": "PAPERS", "url": row.get("questionPaperReaderUrl"), "reason": "the PDF shows another exam or year"})
        else:
            kept.append(row)
    print("paper pages:", {v: verdicts.count(v) for v in set(verdicts)}, flush=True)
    return kept
