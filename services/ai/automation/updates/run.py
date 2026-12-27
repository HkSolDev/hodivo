"""Finds, checks and relates exam updates, then writes them for review. It never imports."""

import argparse
import json
import pathlib
import subprocess
from services.ai.automation.ai_runners import Client
from services.ai.automation.collect.site_catalogue import fetch_catalogue, load_env
from services.ai.automation.collect.trends import fetch_trends
from services.ai.automation.updates.check import check
from services.ai.automation.updates.dedupe import new_only
from services.ai.automation.updates.find import find
from services.ai.automation.updates.published import published_updates
from services.ai.automation.updates.relate import relate

HERE = pathlib.Path(__file__).resolve().parents[1]
ROOT = HERE.parents[2]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--prompts", required=True)
    parser.add_argument("--today", required=True)
    parser.add_argument("--out", required=True)
    args = parser.parse_args()
    text = pathlib.Path(args.prompts).read_text()
    owner = text[text.index("## 02."):text.index("## 03.")]
    rules = {x.split("\n", 1)[0].strip(): x.split("\n", 1)[1].strip()
             for x in (HERE / "prompts/updates.md").read_text().split("\n## ")[1:]}
    client = Client("", "", load_env().get("SERPAPI_API_KEY", ""), 0)
    trends = fetch_trends(client)
    jobs = [{"id": str(j["id"]), "postName": j.get("postName"), "organization": j.get("organization")} for j in fetch_catalogue()]
    failures = list(client.failures)
    found = find(owner, rules["FIND"], args.today, trends, jobs, failures, rules["TREND"])
    kept, rejected = check(found, rules["CHECK"], args.today, failures)
    try:
        fresh = new_only(kept, published_updates())
        print(f"already on the site: {len(kept) - len(fresh)}")
        kept = fresh
    except (OSError, ValueError) as error:
        print(f"could not read published updates: {error}")
    out = pathlib.Path(args.out)
    out.write_text(json.dumps({"updates": kept}, ensure_ascii=False, indent=2) + "\n")
    out.with_name(out.stem + ".relations.json").write_text(json.dumps(relate(kept, rules["RELATE"], jobs, failures), ensure_ascii=False, indent=2) + "\n")
    out.with_name(out.stem + ".log.json").write_text(json.dumps({"rejected": rejected, "failures": failures}, ensure_ascii=False, indent=2) + "\n")
    print(f"found={len(found)} confirmed={len(kept)} rejected={len(rejected)} failures={len(failures)}")
    subprocess.run(["node", "--import", "tsx", "services/ai/automation/updates/validate.mjs", str(out.resolve())], cwd=ROOT, timeout=300)


if __name__ == "__main__":
    main()
