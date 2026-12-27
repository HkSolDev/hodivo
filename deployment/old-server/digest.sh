#!/bin/bash
set -eu
home=${HOME:?}
root=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
# cron has a bare PATH; AGY is a snap and Codex lives in ~/.local/bin.
export PATH="$home/.local/node24/bin:$home/.local/bin:/snap/bin:/usr/local/bin:/usr/bin:/bin"
mkdir -p "$home/hodivo-logs" "$home/hodivo-data"
cd "$root"
. deployment/old-server/wait-for-network.sh
stamp=$(date +%Y%m%d-%H%M%S)
log="$home/hodivo-logs/digest-$stamp.log"
db="$home/hodivo-data/email-digest.sqlite"
export DIGEST_DB_PATH="$db"
send() {
  node --env-file=.env --dns-result-order=ipv4first --no-network-family-autoselection --import tsx src/email-digest/sender/run.ts --send >>"$log" 2>&1
}
status=0
send || {
  # One retry, an hour later. Safe: everyone is recorded before their email goes out,
  # so this run only reaches people the first one did not.
  echo "failed; trying again in one hour" >>"$log"
  sleep 3600
  . deployment/old-server/wait-for-network.sh
  send || status=$?
}
# Backed up even after a partly failed run: it still holds who was mailed.
if [ -f "$db" ]; then
  cp "$db" "$home/hodivo-data/email-digest-$stamp.sqlite"
  ls -1t "$home/hodivo-data"/email-digest-2*.sqlite | tail -n +15 | xargs -r rm -f
fi
exit $status
