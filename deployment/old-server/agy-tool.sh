#!/bin/bash
# AGY cannot open pages on this server, so it gets one read-only tool, and headless runs need it allowed by name.
# Usage: agy-tool.sh add | remove. "serve" is what AGY itself starts.
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
conf=$HOME/snap/antigravity-cli/common/.gemini/antigravity-cli/settings.json

allow() {
  python3 - "$conf" "$1" <<'PY'
import json, pathlib, sys
path, mode = pathlib.Path(sys.argv[1]), sys.argv[2]
data = json.loads(path.read_text()) if path.exists() else {}
rules = data.setdefault("permissions", {}).setdefault("allow", [])
rule = "mcp(pagetool/read_page)"
rules[:] = [r for r in rules if r != rule] + ([rule] if mode == "add" else [])
path.parent.mkdir(parents=True, exist_ok=True)
path.write_text(json.dumps(data, indent=2))
PY
}

case ${1:-} in
  serve)
    cd "$root"
    PYTHONPATH="$root:$root/deployment/old-server/ipv4" exec python3 -m services.ai.automation.page_tool
    ;;
  add)
    printf '#!/bin/sh\nexec %s serve\n' "$root/deployment/old-server/agy-tool.sh" >"$root/deployment/old-server/agy-tool-serve.sh"
    chmod +x "$root/deployment/old-server/agy-tool-serve.sh"
    agy mcp add pagetool "$root/deployment/old-server/agy-tool-serve.sh"
    allow add
    ;;
  remove)
    agy mcp remove pagetool
    allow remove
    rm -f "$root/deployment/old-server/agy-tool-serve.sh"
    ;;
  *)
    echo "usage: $0 add|remove" >&2
    exit 2
    ;;
esac
