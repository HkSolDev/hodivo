# Hodivo (`hodivo.app`) — AWS EC2 Production Deployment

Last verified: **2026-12-23** (`main` commit `175c108`, GitHub Actions run `51432273691`).

## 1. Architecture Overview

All live serving traffic for `hodivo.app` and `api.hodivo.app` runs on a single **AWS EC2 `t4g.small` (`ap-south-1`, Mumbai)** instance using plain **Docker Compose** (no Coolify) behind a **Cloudflare Tunnel**.

- **Primary write DB:** Neon PostgreSQL (`ap-southeast-1` Singapore) — accessed via `DATABASE_URL`.
- **Local read replica (`slave-db`):** PostgreSQL 18 container on EC2's internal Docker network — accessed via `SLAVE_DATABASE_URL`, kept in sync in real time via Redis Stream `hodivo:sync:v1` (`sync-worker`).
- **Batch scrapers / PDF / AI extraction:** Kept **off EC2** on `akash9568` (`deployment/worker.Dockerfile`), pushing structured JSON over HTTPS (`INGEST_TOKEN`) to `https://api.hodivo.app`.
- **Notifications (`notification-fanout-worker`):** Deferred for now.

## 2. AWS Infrastructure (`ap-south-1`, Account `757952400757`)

| Resource       | ID / Value                                                 | Notes                                                                          |
| -------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------ |
| EC2 Instance   | `i-01a92a5aeedafe243` (`hodivo-prod-ec2`)                  | `t4g.small`, `ap-south-1a`, Ubuntu 24.04 ARM64 (`ami-0209a4f7d15e83b70`)       |
| Root Volume    | `20 GB gp3` (encrypted, `DeleteOnTermination`)             | `2.0 GiB` swapfile (`/swapfile`, `vm.swappiness=10`, `vm.overcommit_memory=1`) |
| CPU Credits    | `standard`                                                 | Prevents surprise T4g surplus burst charges                                    |
| Elastic IP     | `15.252.28.0` (`eipalloc-0e48862032b825580`)               | Whitelisted in Razorpay Live alongside `106.215.163.107` (rollback)            |
| Security Group | `sg-0d483bba18af0dd2d` (`hodivo-ec2-sg`)                   | **0 inbound ports open**; outbound `0.0.0.0/0`                                 |
| VPC / Subnet   | `vpc-0f481960dde02fa75` / `subnet-082e70037f732050f`       | Default VPC (`172.31.0.0/16`)                                                  |
| Access / Shell | IAM role `hodivo-ec2-ssm` (`AmazonSSMManagedInstanceCore`) | AWS SSM Session Manager only (no SSH key, port 22 closed)                      |
| Metadata       | IMDSv2 required (`HttpTokens=required`)                    | Hardened instance metadata                                                     |
| App Directory  | `/opt/hodivo` (`chmod 700`, `ubuntu:ubuntu`)               | Contains `docker-compose.prod.yml` and `.env.ec2` (`chmod 600`)                |
| Estimated Cost | `~$17.81/mo`                                               | `t4g.small` `~$12.26` + `20 GB gp3` `~$1.90` + EIP `~$3.65`                    |

## 3. Containers & Memory Limits (`docker-compose.prod.yml`)

Total `mem_limit`: **`1,664 MiB`** on `t4g.small` (`1.8 GiB` usable RAM + `2.0 GiB` swap). Idle/light-load usage measured **`~414 MiB`** total (`921 MiB` RAM available, `0 MB` swap used).

| Container             | Image                                    | `mem_limit` | Key Settings                                                                |
| --------------------- | ---------------------------------------- | ----------- | --------------------------------------------------------------------------- |
| `hodivo-frontend`     | `ghcr.io/hksoldev/hodivo-frontend:<sha>` | `384m`      | `BACKEND_INTERNAL_URL=http://aptus-api:8080`, `next_cache:/app/.next/cache` |
| `hodivo-api`          | `ghcr.io/hksoldev/hodivo-api:<sha>`      | `384m`      | `--max-old-space-size=256`, IPv4 DNS flags, `healthcheck` on `:8080/health` |
| `hodivo-sync-worker`  | `ghcr.io/hksoldev/hodivo-api:<sha>`      | `256m`      | `--max-old-space-size=192`, `src/worker/sync-worker.ts`, no healthcheck     |
| `hodivo-slave-db`     | `postgres:18-alpine`                     | `384m`      | `shared_buffers=128MB`, `work_mem=4MB`, `max_connections=30`, internal only |
| `hodivo-redis-public` | `redis:7-alpine`                         | `96m`       | AOF on, `--maxmemory 48mb --maxmemory-policy volatile-lru`                  |
| `hodivo-redis-auth`   | `redis:7-alpine`                         | `96m`       | AOF on, `--maxmemory 48mb --maxmemory-policy noeviction`                    |
| `hodivo-cloudflared`  | `cloudflare/cloudflared:latest`          | `64m`       | Outbound-only tunnel (`--no-autoupdate`)                                    |

All services use `json-file` log rotation (`10m` × 3). Zero host ports are published.

### Environment Highlights (`/opt/hodivo/.env.ec2`, **no secrets in Git**)

- `SLAVE_POSTGRES_USER=hodivo`, `SLAVE_POSTGRES_DB=hodivo_slave`, alphanumeric `SLAVE_POSTGRES_PASSWORD` (rotated after initial setup).
- `HODIVO_RAZORPAY_LIVE_PILOT_CHECKOUT_ENABLED=1` (must be `1`, not `true`; `HODIVO_RAZORPAY_LIVE_KEY_ID` must start with `rzp_live_`).
- `AFFILIATE_ENABLED=true` (added in PR #157).
- `INDEXNOW_ENABLED=true` (enabled at live cutover; keep `false` on test/rehearsal environments).
- `SITE_URL=https://hodivo.app`, `BETTER_AUTH_URL=https://hodivo.app`.

## 4. Cloudflare Tunnel Routing & Rollback

### Live Tunnel (`hodivo-ec2-rehearsal`, `978565e2-96d2-4bcf-b2d9-a38b12033850`)

- `hodivo.app` → `http://frontend:3000` (DNS CNAME Proxied, `TTL Auto`)
- `api.hodivo.app` → `http://aptus-api:8080` (DNS CNAME Proxied, `TTL Auto`)
- Rehearsal hostnames kept alongside: `ec2-test.hodivo.app`, `ec2-api-test.hodivo.app`
- Old Workers Route (`hodivo.app/*` → `hodivo-cloud-run`) removed.

### Recorded Rollback Values (Keep `akash9568` Warm 48–72h)

- **DNS `api.hodivo.app`:** `CNAME` → `b138891e-cac6-4c03-8e1e-640c19549f18.cfargotunnel.com` (`Proxied`, `TTL Auto`)
- **DNS `hodivo.app`:** `CNAME` → `hodivo-frontend-preview-942774459264.asia-south1.run.app` (`Proxied`, `TTL Auto`)
- **Workers Route:** `hodivo.app/*` → `hodivo-cloud-run` (`Fail closed (block)`)
- **Razorpay Live IP Whitelist:** Keep `106.215.163.107` alongside `15.252.28.0` during the rollback window.
- **Data catch-up on rollback:** Run `sync-worker.ts --backfill` on `akash9568` before serving traffic there if any live writes occurred on EC2.

## 5. Automatic Build & Deploy (GitHub OIDC → AWS SSM)

Workflow: [`.github/workflows/publish-ec2-images.yml`](../.github/workflows/publish-ec2-images.yml) (PR #156, PR #158, PR #159).

- **On every push to `main`** touching app/backend/Dockerfile/workflow paths:
  1. `build-and-push` (`ubuntu-24.04-arm`, ~2m 30s) builds and pushes `linux/arm64` images tagged with `${{ github.sha }}` and `:latest` to GHCR.
  2. `deploy-ec2` (~1m 18s) assumes IAM role `arn:aws:iam::757952400757:role/hodivo-github-deploy` via GitHub OIDC (no static AWS keys in GitHub).
     - Trust policy locked strictly to GitHub's immutable subject: `repo:HkSolDev@114517078/hodivo@1360086546:ref:refs/heads/main`.
     - Inline policy (`hodivo-ssm-deploy`) grants only `ssm:SendCommand` on `i-01a92a5aeedafe243` + `AWS-RunShellScript`, and `ssm:GetCommandInvocation`.
  3. SSM deploy script (protected by `flock -n /tmp/hodivo-deploy.lock`, `--timeout-seconds 360`, `80 × 5s` polling):
     - Validates both image refs against `^ghcr\.io/[a-z0-9._-]+/hodivo-(api|frontend):[0-9a-f]{40}$`.
     - Saves `.env.ec2.prev`, updates pinned SHA tags in `.env.ec2` (`ubuntu:ubuntu`, `chmod 600`), runs `pull --quiet`.
     - Runs `up -d --no-deps --wait --wait-timeout 120 aptus-api frontend`, then `up -d --no-deps sync-worker` (no `--wait`, since `sync-worker` disables Docker healthcheck).
     - Polls `hodivo-sync-worker` logs for `sync-worker listening on hodivo:sync:v1`.
     - On any failure, automatically restores `.env.ec2.prev`, restarts previous containers, and logs `ROLLBACK_OK` or `ROLLBACK_FAILED`.
     - After success, runs `docker image prune -af --filter "until=168h" || echo "PRUNE_WARNING"`.

### Caveats for Future Changes

- **Prisma schema migrations** are **not** run automatically by `deploy-ec2`. Apply migrations intentionally to **both** Neon (`DATABASE_URL`) and `slave-db` (`SLAVE_DATABASE_URL`, e.g. via a one-shot `node:24-alpine` container running `prisma@7.10.0 migrate deploy --config prisma7.config.ts`) before merging schema changes.
- **`docker-compose.prod.yml` changes** are not synced automatically to `/opt/hodivo/docker-compose.prod.yml` — copy/patch manually via SSM when modifying Compose.
- **Database backfill command** (used for initial load / recovery):
  ```bash
  docker exec hodivo-sync-worker node --dns-result-order=ipv4first --no-network-family-autoselection --import tsx src/worker/sync-worker.ts --backfill
  ```

## 6. Post-Cutover Verification (2026-12-23)

- **Public endpoints (all `HTTP 200`, no `x-cloud-trace-context`):**
  - `https://hodivo.app/`, `https://hodivo.app/api/health`, `https://api.hodivo.app/health`, `https://api.hodivo.app/api/jobs?limit=5`, `https://hodivo.app/mock-tests`, `https://hodivo.app/indexnow-key.txt`, `https://hodivo.app/ads.txt`.
- **Internal EC2 latency:** `/health` `0.28 ms`, `/api/jobs?limit=5` `20 ms`, `/` SSR `43 ms`, `/mock-tests` SSR `44 ms`.
  - _(Note: Some Indian ISPs route Cloudflare free-tier traffic via European POPs like `MRS`/`CDG`, adding ~1s network RTT externally.)_
- **Data parity (`hodivo-slave-db`):** 59 Prisma migrations applied (`50` tables); backfill complete (`sources: 397`, `examVersions: 9`, `attempts: 7`, `examPapers: 290`, `recruitmentUpdates: 179`, `Post: 757`).
- **Razorpay Live:** `GET https://api.razorpay.com/v1/orders?count=1` returned `HTTP 200` from EIP `15.252.28.0`.
- **Auto-deploy verification:** Run `51432273691` (`175c108`) completed `success` (`build-and-push` `2m 29s`, `deploy-ec2` `1m 18s`).

## 7. Follow-Up Housekeeping

- [ ] Remove `/tmp/hodivo.env` from local Mac (`rm -f /tmp/hodivo.env`).
- [ ] After 48–72h of stable EC2 traffic: remove `106.215.163.107` from Razorpay Live IP whitelist and retire Google Cloud Run `hodivo-frontend-preview` + Cloud Build trigger.
- [ ] Replace local AWS CLI `root` session with a scoped, MFA-backed IAM admin user.
- [ ] Configure `notification-fanout-worker` when automated notifications are ready.
