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


def drop_held(bundle, called_off, closed, differences):
    """The models decide both. An unsettled "called off" or "staff only" from either one holds the post."""
    def disputed(n, field, answer):
        return any(str(d.get("mine")).lower() == answer for d in differences
                   if bits_of(bundle, d.get("path")) == ["posts", str(n), field])

    def one_post(bits):
        return len(bits) == 3 and bits[0] == "posts" and bits[1].isdigit() and int(bits[1]) < len(bundle.get("posts", []))

    # A path that names no one post cannot be settled, so it holds every post rather than none.
    unclear = any(bits_of(bundle, d.get("path"))[-1] == field and str(d.get("mine")).lower() == answer
                  and not one_post(bits_of(bundle, d.get("path")))
                  for d in differences for field, answer in (("called_off", "true"), ("open_to_outsiders", "false")))

    held, kept = [], []
    for n, post in enumerate(bundle.get("posts", [])):
        off = (n < len(called_off) and called_off[n]) or disputed(n, "called_off", "true")
        staff = (n < len(closed) and closed[n]) or disputed(n, "open_to_outsiders", "false")
        value, outsiders = post.pop("called_off", None), post.get("open_to_outsiders")
        if unclear or yes(value) or (off and str(value).lower() != "false") or (staff and not yes(outsiders)):
            held.append(post.get("postName"))
            post.pop("open_to_outsiders", None)
        else:
            kept.append(post)
    bundle["posts"] = kept
    return held


def drop_undated_walk_ins(bundle, item, dated):
    """Holds a walk-in whose disputed date was removed: it may already be over."""
    how = f"{item.get('name')} {(item.get('facts') or {}).get('apply_method')}"
    if not re.search(r"walk.?in", how, re.I):
        return []
    lost = [n for n, x in enumerate(bundle.get("posts", [])) if n < len(dated) and dated[n] and not x.get("applicationLastDate")]
    return [bundle["posts"][n] for n in lost]


def yes(value):
    return str(value).lower() == "true"


def process(item, section, args_today):
    evidence = {"item": item.get("name"), "sources": {}, "differences": [], "settlements": [], "runner_failures": []}
    known = json.dumps({k: item.get(k) for k in ("name", "notice_url", "apply_url", "location", "facts", "date_source")} | {"today": args_today}, ensure_ascii=False)
    tail = "\n\nKnown job facts:\n" + known + "\n\n" + COLLECT
    try:
        got, _ = invoke(agy, codex, section + tail, evidence["runner_failures"])
        bundle = got["bundle"]
        evidence["sources"] = got.get("sources", {})
        # Read before the check and settlement can change it; the field must exist for the checker to correct it.
        # An unanswered field stays null, never a guessed yes or no.
        called_off = [yes(x.setdefault("called_off", None)) for x in bundle.get("posts", [])]
        closed = [str(x.setdefault("open_to_outsiders", None)).lower() == "false" for x in bundle.get("posts", [])]
        dated = [bool(x.get("applicationLastDate")) for x in bundle.get("posts", [])]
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
        # A date the checker disputed counts too, even where the first model gave none.
        argued = any(str(d.get("path")).endswith("applicationLastDate") for d in evidence["differences"])
        walk_ins = drop_undated_walk_ins(bundle, item, [had or argued for had in dated])
        evidence["held_posts"] = drop_held(bundle, called_off, closed, evidence["differences"])
        if walk_ins:
            # By object, not name: two posts may share one.
            still = [x for x in bundle["posts"] if any(x is y for y in walk_ins)]
            evidence["held_posts"] += [x.get("postName") for x in still]
            bundle["posts"] = [x for x in bundle["posts"] if not any(x is y for y in still)]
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
