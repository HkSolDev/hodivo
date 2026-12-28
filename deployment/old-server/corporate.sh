#!/bin/bash
# Corporate jobs and learning paths: run once, or turn its own schedule (4 times a day) on and off.
# Separate from schedule.sh, which also sends the digest and collects government jobs.
set -eu
marker='# hodivo-corporate'
home=${HOME:?}
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
root=$(CDPATH= cd -- "$here/../.." && pwd)
current=$(crontab -l 2>/dev/null || :)
kept=$(printf '%s\n' "$current" | grep -Fv "$marker" || :)
case ${1-} in
  on) printf '%s\n30 3,9,15,21 * * * %s/corporate.sh run %s\n' "$kept" "$here" "$marker" | crontab - ;;
  off) printf '%s\n' "$kept" | crontab - ;;
  status) if printf '%s\n' "$current" | grep -Fq "$marker"; then echo on; else echo off; fi ;;
  run)
    export PATH="$home/.local/node24/bin:$home/.local/bin:/snap/bin:/usr/local/bin:/usr/bin:/bin"
    export PYTHONPATH="$root/deployment/old-server/ipv4"
    export HODIVO_API=https://api.hodivo.app
    mkdir -p "$home/hodivo-logs"
    cd "$root"
    # One run at a time: a slow run must not be joined by the next.
    exec 9>"$home/hodivo-logs/corporate.lock"
    flock -n 9 || exit 0
    . deployment/old-server/wait-for-network.sh
    # Only the two values this needs; the rest of .env stays unread.
    for name in INGEST_TOKEN GEMINI_API_KEY; do
      value=$(sed -n "s/^$name=//p" .env | tail -1 | tr -d "\"'")
      if [ -n "$value" ]; then export "$name=$value"; fi
    done
    # Two processes follow, each with its own cap, so this is 0.50 USD a run.
    export CORPORATE_GEMINI_BUDGET=0.25
    log="$home/hodivo-logs/corporate-$(date +%Y%m%d-%H%M%S).log"
    # Closed jobs come down first, so a run never leaves them up while it collects.
    python3 -m services.ai.corporate.dead --publish >"$log" 2>&1 || :
    python3 -m services.ai.corporate.run --days 3 --rotate 4 --per-city 3 --per-company 3 --publish >>"$log" 2>&1 || :
    python3 -m services.ai.corporate.paths --missing 2 --publish >>"$log" 2>&1
    ;;
  *) echo "usage: $0 run|on|off|status" >&2; exit 2 ;;
esac
