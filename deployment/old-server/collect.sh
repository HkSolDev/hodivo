#!/bin/bash
set -eu
home=${HOME:?}
root=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
# cron has a bare PATH; AGY is a snap and Codex lives in ~/.local/bin.
export PATH="$home/.local/node24/bin:$home/.local/bin:/snap/bin:/usr/local/bin:/usr/bin:/bin"
# The old server has no IPv6 route, and the publish steps would otherwise try it first.
export NODE_OPTIONS=--dns-result-order=ipv4first
export PYTHONPATH="$root/deployment/old-server/ipv4"
mkdir -p "$home/hodivo-logs"
cd "$root"
. deployment/old-server/wait-for-network.sh
stamp=$(date +%Y%m%d-%H%M%S)
python3 services/ai/automation/rotate.py --prompts "$home/hodivo-data/Prompts.md" --publish >"$home/hodivo-logs/collect-$stamp.log" 2>&1
