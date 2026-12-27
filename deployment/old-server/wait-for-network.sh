# Sourced by the cron scripts. The old server is on Wi-Fi, and a run started while it
# is reconnecting used to crash at its first request. Nothing has been sent or published
# at this point, so waiting is safe. After 30 minutes the run goes ahead and reports the error.
for _ in $(seq 1 60); do
  curl -4 -s -o /dev/null --max-time 10 https://api.hodivo.app/api/jobs?limit=1 && break
  sleep 30
done
