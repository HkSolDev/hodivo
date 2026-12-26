# Release checks

Read before preparing a release, a deployment, or an incident fix.

## Production readiness

- Put the real product entry point and its end-to-end acceptance criteria in
  every coding Task Packet. Trace affected callers, persistence, existing data,
  deployment artifacts, and failure paths before choosing the fix.
- Fix the shared product path. Keep customer records, individual URLs, and
  fixture-specific exceptions out of production code. An incident workaround
  requires explicit approval, a regression check, and a removal condition.
- Verify representative new and existing records through the normal entry point
  with release-equivalent builds and service configuration. Check any affected
  migrations, replica or worker wiring, assets, and cache behavior. Include
  failure cases that could otherwise produce a false success.
- Record local checks, release-artifact checks, and live checks separately. After
  an authorized deployment, verify the running revision and the original user
  flow before reporting the fix live. See [Twelve-Factor dev/prod parity](https://12factor.net/dev-prod-parity)
  and [Google SRE canarying releases](https://sre.google/workbook/canarying-releases/).

## Required sync-worker rollout check

Before replacing the production sync worker, verify the candidate image starts
`src/worker/sync-worker.ts` and uses a worker-specific startup command. The API's
`/health` response only proves the HTTP server is up. Verify the running worker
command, its Redis listener, and consumer-group progress before declaring the
rollout complete. Follow the
[sync-worker rollout and rollback runbook](../SLAVE_DB_AND_SYNC.md#production-sync-worker-rollout).
