#!/bin/bash
set -eu
marker='# hodivo-old-server'
dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
case ${1-} in on|off|status) action=$1;; *) echo "usage: $0 on|off|status" >&2; exit 2;; esac
current=$(crontab -l 2>/dev/null || :)
case $action in
  status) if printf '%s\n' "$current" | grep -Fq "$marker"; then echo on; else echo off; fi ;;
  off) printf '%s\n' "$current" | grep -Fv "$marker" | crontab - ;;
  on)
    kept=$(printf '%s\n' "$current" | grep -Fv "$marker" || :)
    here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
    # Debian cron ignores CRON_TZ, so the times are the server's own clock.
    if [ "$(date +%z)" != +0530 ]; then echo 'Server clock is not IST.' >&2; exit 1; fi
    { printf '%s\n' "$kept"
      printf '0 8,19 * * * %s/digest.sh %s\n' "$here" "$marker"
      printf '30 */6 * * * %s/collect.sh %s\n' "$here" "$marker"
    } | crontab - ;;
esac
