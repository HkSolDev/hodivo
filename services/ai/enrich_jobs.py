# Fill, check with a different model, settle. Why: docs/AUTOMATION_DECISIONS.md
import argparse, concurrent.futures, importlib.util, json, os, pathlib, re, subprocess, tempfile, time
from urllib.parse import urlparse

spec = importlib.util.spec_from_file_location("collect_trial", pathlib.Path(__file__).with_name("collect_trial.py"))
trial = importlib.util.module_from_spec(spec)
spec.loader.exec_module(trial)

def parse(text):
    dec = json.JSONDecoder()
    for i, ch in enumerate(text):
        if ch in "[{":
            try: return dec.raw_decode(text, i)[0]
            except json.JSONDecodeError: pass
    raise ValueError("no JSON object in response")

def run(cmd, prompt, answer=None):
    with tempfile.TemporaryDirectory() as cwd:
        out = pathlib.Path(cwd) / "answer.txt"
        try:
            p = subprocess.run(cmd(prompt, out), input=None, stdin=subprocess.DEVNULL,
                               stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                               cwd=cwd, timeout=600, check=True)
            return parse(out.read_text() if answer and out.exists() else p.stdout)
        except Exception as e:
            raise RuntimeError(f"{cmd.__name__}: {e}") from e

def agy(prompt, out):
    return ["agy", "--sandbox", "--model", "gemini-helium-medium", "--print-timeout", "9m", "-p", prompt]

def codex(prompt, out):
    return ["codex", "--search", "exec", "--skip-git-repo-check", "-s", "read-only", "-m", "gpt-6-luna", "-c", "model_reasoning_effort=low", "-o", str(out), prompt]

def invoke(primary, fallback, prompt, failures):
    for runner in (primary, fallback):
        try: return run(runner, prompt, runner is codex), runner.__name__
        except Exception as e: failures.append(str(e))
    raise RuntimeError("both runners failed")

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

def setpath(obj, path, value):
    # Reviewers write posts[0].x, posts.0.x or drop the post prefix altogether.
    bits = re.sub(r"\[(\d+)\]", r".\1", path).split("."); cur = obj
    if bits[0] not in obj and len(obj.get("posts", [])) == 1:
        bits = ["posts", "0"] + bits
    for bit in bits[:-1]:
        cur = cur[int(bit)] if isinstance(cur, list) else cur[bit]
    key = int(bits[-1]) if isinstance(cur, list) else bits[-1]
    if (isinstance(cur, list) and key < len(cur)) or (isinstance(cur, dict) and key in cur): cur[key] = reshape(cur[key], value)

def clean(bundle, item):
    source = bundle.setdefault("source", {})
    if not source.get("name"): source["name"] = item.get("facts", {}).get("organisation") or item.get("name") or "Unknown"
    if not source.get("url"): source["url"] = item.get("notice_url") or item.get("apply_url")
    for post in bundle.get("posts", []):
        # Students know their own relaxation; null makes matching say "verify" instead of guessing.
        post["categoryRelaxationRules"] = post["categoryRelaxationApplies"] = None
        for rule in (post.get("eligibilityRules") or {}).get("age_rules") or []:
            rule["relaxation_years"] = None
        reviewed = post.get("reviewedDetails") or {}
        # The importer accepts only these shapes.
        for row in reviewed.get("vacancy_breakdown") or []:
            if isinstance(row, dict) and row.get("reservation_type") not in (None, "vertical", "horizontal", "total", "other"):
                row["reservation_type"] = "other"
        fees = reviewed.get("fee_rules")
        if isinstance(fees, dict):
            reviewed["fee_rules"] = [fees] if fees.get("amount") else []
        post["postName"] = re.sub(r"\s*\[Advt[^\]]*\]", "", post.get("postName") or "")
        title = post.get("seoTitle")
        if isinstance(title, str) and len(title) > 60:
            title = title[:61].rsplit(" ", 1)[0]
            post["seoTitle"] = title or post["seoTitle"][:60]
    for obj, key in [(source, k) for k in ("url", "notificationPdfUrl", "officialSiteUrl", "applyUrl")]:
        url = obj.get(key)
        host = (urlparse(url).hostname or "").lower() if isinstance(url, str) else ""
        if any(b in host for b in trial.BAD_HOSTS):
            obj[key] = item.get("notice_url") if key != "applyUrl" else item.get("apply_url")

PROMPTS = {part.split("\n", 1)[0].strip(): part.split("\n", 1)[1].strip()
           for part in pathlib.Path(__file__).with_name("prompts").joinpath("job_checks.md").read_text().split("\n## ")[1:]}
COLLECT, CHECK, SETTLE = PROMPTS["COLLECT"], PROMPTS["CHECK"], PROMPTS["SETTLE"]

def process(item, section, args_today):
    evidence = {"item": item.get("name"), "sources": {}, "differences": [], "settlements": [], "runner_failures": []}
    known = json.dumps({k: item.get(k) for k in ("name", "notice_url", "apply_url", "location", "facts", "date_source")} | {"today": args_today}, ensure_ascii=False)
    tail = "\n\nKnown job facts:\n" + known + "\n\n" + COLLECT
    try:
        got, _ = invoke(agy, codex, section + tail, evidence["runner_failures"])
        bundle = got["bundle"]; evidence["sources"] = got.get("sources", {})
        flagged = [bool(re.search(r"postponed|cancell?ed|withdrawn", x.get("postName", ""), re.I)) for x in bundle.get("posts", [])]
        review = CHECK + "\nSources used so far: " + json.dumps(evidence["sources"]) + "\nBundle:\n" + json.dumps(bundle, ensure_ascii=False)
        checked, _ = invoke(codex, agy, review, evidence["runner_failures"])
        evidence["differences"] = checked.get("differences", [])
        evidence["confirmed"] = checked.get("confirmed", [])
        if evidence["differences"]:
            settle = SETTLE + "\nBundle:\n" + json.dumps(bundle, ensure_ascii=False) + "\nDifferences:\n" + json.dumps(evidence["differences"], ensure_ascii=False)
            settled, _ = invoke(agy, codex, settle, evidence["runner_failures"])
            evidence["settlements"] = settled if isinstance(settled, list) else settled.get("settlements", [])
            for s in evidence["settlements"]:
                try: setpath(bundle, s["path"], s.get("value"))
                except (KeyError, IndexError, ValueError, TypeError): evidence.setdefault("unapplied", []).append(s.get("path"))
        # A disputed value nobody settled is removed rather than published.
        settled_paths = {s.get("path") for s in evidence["settlements"]}
        for d in evidence["differences"]:
            path = str(d.get("path"))
            if path not in settled_paths and not path.endswith("postName"):
                try: setpath(bundle, path, None)
                except (KeyError, IndexError, ValueError, TypeError): evidence.setdefault("unapplied", []).append(path)
        clean(bundle, item)
        called_off = [x for n, x in enumerate(bundle.get("posts", [])) if (n < len(flagged) and flagged[n]) or re.search(r"postponed|cancell?ed|withdrawn", json.dumps(x), re.I)]
        evidence["held_posts"] = [x.get("postName") for x in called_off]
        bundle["posts"] = [x for x in bundle.get("posts", []) if x not in called_off]
        return bundle, evidence
    except Exception as e:
        evidence["runner_failures"].append(str(e)); return None, evidence

def main():
    p = argparse.ArgumentParser(); p.add_argument("--in", dest="input", required=True); p.add_argument("--prompts", required=True); p.add_argument("--today", required=True); p.add_argument("--limit", type=int, default=2); p.add_argument("--out", required=True)
    a = p.parse_args(); started = time.monotonic()
    text = pathlib.Path(a.prompts).read_text(); section = text[text.index("## 01. Find Government Jobs"):text.index("## 02.")]
    data = json.loads(pathlib.Path(a.input).read_text()); items = [i for i in data["items"] if i.get("status") == "would_publish"][:a.limit]
    results = [None] * len(items)
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        fs = {pool.submit(process, item, section, a.today): n for n, item in enumerate(items)}
        evidence = [None] * len(items)
        for f, n in fs.items():
            try: results[n], evidence[n] = f.result()
            except Exception as e: evidence[n] = {"item": items[n].get("name"), "sources": {}, "differences": [], "settlements": [], "runner_failures": [str(e)]}
    out = pathlib.Path(a.out); out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"bundles": [b for b in results if b], "allowEmpty": False}, indent=2) + "\n")
    out.with_name(out.stem + ".evidence.json").write_text(json.dumps(evidence, indent=2) + "\n")
    print(f"processed={len(items)} bundles={sum(b is not None for b in results)} failed={sum(b is None for b in results)} seconds={time.monotonic()-started:.1f}")

if __name__ == "__main__": main()
