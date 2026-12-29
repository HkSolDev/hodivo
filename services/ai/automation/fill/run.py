"""Runs fill, independent check and settlement for collected jobs."""
# Fill, check with a different model, settle. Why: docs/AUTOMATION_DECISIONS.md
import argparse
import concurrent.futures
import json
import os
import pathlib
import re
import time
from services.ai.automation.ai_runners import agy, codex, invoke
from services.ai.automation.fill.settle import bits_of, setpath
from services.ai.automation.fill.clean import clean

PROMPTS = {part.split("\n", 1)[0].strip(): part.split("\n", 1)[1].strip()
           for part in (pathlib.Path(__file__).resolve().parents[1] / "prompts" / "job_checks.md").read_text().split("\n## ")[1:]}
COLLECT, CHECK, SETTLE = PROMPTS["COLLECT"], PROMPTS["CHECK"], PROMPTS["SETTLE"]

CALLED_OFF = r"(postponed|cancell?ed|withdrawn)"
# "has been cancelled" or "recruitment cancelled"; not "will be cancelled" or "a cancelled cheque".
NOTICE = re.compile(rf"\b(is|are|was|were|has been|have been|had been|stands?)( hereby| now| since)? {CALLED_OFF}\b|"
                    rf"\b(recruitment|advertisement|notification|examination|exam|drive|interview|walk-in) {CALLED_OFF}\b", re.I)


def texts(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, (dict, list)):
        for item in value.values() if isinstance(value, dict) else value:
            yield from texts(item)


def is_called_off(post):
    """The name says so in any wording; other text must state it as fact, not as a condition."""
    if any(re.search(CALLED_OFF, str(post.get(k) or ""), re.I) for k in ("postName", "display_title")):
        return True
    return any(NOTICE.search(sentence) and not re.search(r"\b(if|unless|re-?scheduled)\b", sentence, re.I)
               for text in texts(post) for sentence in re.split(r"(?<=[.;!?])\s+", text))


def process(item, section, args_today):
    evidence = {"item": item.get("name"), "sources": {}, "differences": [], "settlements": [], "runner_failures": []}
    known = json.dumps({k: item.get(k) for k in ("name", "notice_url", "apply_url", "location", "facts", "date_source")} | {"today": args_today}, ensure_ascii=False)
    tail = "\n\nKnown job facts:\n" + known + "\n\n" + COLLECT
    try:
        got, _ = invoke(agy, codex, section + tail, evidence["runner_failures"])
        bundle = got["bundle"]
        evidence["sources"] = got.get("sources", {})
        # Read before the check and settlement can reword the name and lose the warning.
        flagged = [bool(re.search(r"postponed|cancell?ed|withdrawn", x.get("postName", ""), re.I)) for x in bundle.get("posts", [])]
        review = CHECK + "\nSources used so far: " + json.dumps(evidence["sources"]) + "\nBundle:\n" + json.dumps(bundle, ensure_ascii=False)
        checked, _ = invoke(codex, agy, review, evidence["runner_failures"])
        evidence["differences"] = checked.get("differences", [])
        evidence["confirmed"] = checked.get("confirmed", [])
        if evidence["differences"]:
            settle = SETTLE + "\nBundle:\n" + json.dumps(bundle, ensure_ascii=False) + "\nDifferences:\n" + json.dumps(evidence["differences"], ensure_ascii=False)
            settled, _ = invoke(agy, codex, settle, evidence["runner_failures"])
            evidence["settlements"] = settled if isinstance(settled, list) else settled.get("settlements", [])
        # Compared as paths, not text: "posts[0].x" and "posts.0.x" are one field.
        settled = []
        for s in evidence["settlements"]:
            try:
                if setpath(bundle, s["path"], s.get("value")):
                    settled.append(bits_of(bundle, s["path"]))
                    continue
            except (KeyError, IndexError, ValueError, TypeError):
                pass
            evidence.setdefault("unapplied", []).append(s.get("path"))
        # A disputed value nobody settled is removed rather than published.
        for d in evidence["differences"]:
            path = str(d.get("path"))
            if bits_of(bundle, path) not in settled and not path.endswith("postName"):
                try:
                    setpath(bundle, path, None)
                except (KeyError, IndexError, ValueError, TypeError):
                    evidence.setdefault("unapplied", []).append(path)
        clean(bundle, item)
        called_off = [x for n, x in enumerate(bundle.get("posts", [])) if (n < len(flagged) and flagged[n]) or is_called_off(x)]
        evidence["held_posts"] = [x.get("postName") for x in called_off]
        bundle["posts"] = [x for x in bundle.get("posts", []) if x not in called_off]
        return bundle, evidence
    except Exception as e:
        evidence["runner_failures"].append(str(e))
        return None, evidence

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--in", dest="input", required=True)
    p.add_argument("--prompts", required=True)
    p.add_argument("--today", required=True)
    p.add_argument("--limit", type=int, default=2)
    p.add_argument("--out", required=True)
    a = p.parse_args()
    started = time.monotonic()
    text = pathlib.Path(a.prompts).read_text()
    section = text[text.index("## 01. Find Government Jobs"):text.index("## 02.")]
    data = json.loads(pathlib.Path(a.input).read_text())
    items = [i for i in data["items"] if i.get("status") == "would_publish"][:a.limit]
    results = [None] * len(items)
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        fs = {pool.submit(process, item, section, a.today): n for n, item in enumerate(items)}
        evidence = [None] * len(items)
        for f, n in fs.items():
            try: results[n], evidence[n] = f.result()
            except Exception as e:
                evidence[n] = {"item": items[n].get("name"), "sources": {}, "differences": [], "settlements": [], "runner_failures": [str(e)]}
    out = pathlib.Path(a.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"bundles": [b for b in results if b], "allowEmpty": False}, indent=2) + "\n")
    out.with_name(out.stem + ".evidence.json").write_text(json.dumps(evidence, indent=2) + "\n")
    print(f"processed={len(items)} bundles={sum(b is not None for b in results)} failed={sum(b is None for b in results)} seconds={time.monotonic()-started:.1f}")


if __name__ == "__main__":
    os.environ["HODIVO_NO_PDF_TEXT"] = "1"  # read by page_tool, started by the model
    main()
