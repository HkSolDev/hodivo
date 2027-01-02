#!/bin/sh
set -eu
if [ "${HODIVO_DEV_CLEAN_ENV:-}" != 1 ]; then
  exec env -i HOME="$HOME" PATH="$PATH" HODIVO_DEV_CLEAN_ENV=1 \
    HODIVO_AD_DELIVERY_PILOT_CAMPAIGN_ID="${HODIVO_AD_DELIVERY_PILOT_CAMPAIGN_ID:-}" \
    NEXT_PUBLIC_HODIVO_AD_DELIVERY_PILOT="${NEXT_PUBLIC_HODIVO_AD_DELIVERY_PILOT:-}" sh "$0" "$@"
fi
cd "$(dirname "$0")/.."

export NODE_ENV=development DOTENV_CONFIG_PATH=/dev/null
export HOST=127.0.0.1 PORT=8081
export SITE_URL=http://localhost:8080 BETTER_AUTH_URL=http://localhost:8080
export BACKEND_INTERNAL_URL=http://127.0.0.1:8081
export FRONTEND_REVALIDATE_URL=http://localhost:8080/api/revalidate-jobs
export DATABASE_URL=postgresql://hodivo:hodivo-dev@127.0.0.1:55432/hodivo
export SLAVE_DATABASE_URL=postgresql://hodivo:hodivo-dev@127.0.0.1:55433/hodivo
export JOBS_REDIS_URL=redis://127.0.0.1:56379/0
export SYNC_REDIS_URL=redis://127.0.0.1:56379/0
export TYPING_REDIS_URL=redis://127.0.0.1:56379/0
export AUTH_REDIS_URL=redis://127.0.0.1:56379/1
export INDEXNOW_ENABLED=false

if [ "${1:-}" = setup ]; then
  for secret_file in .hodivo-dev-token .hodivo-dev-auth-secret; do
    if [ ! -s "$secret_file" ]; then
      (umask 077; node -p "require('node:crypto').randomBytes(32).toString('hex')" > "$secret_file")
    fi
  done
fi
case "${1:-}" in
  api|web|worker|seed)
    if [ ! -s .hodivo-dev-token ]; then
      echo 'Run pnpm dev:local setup first.' >&2
      exit 1
    fi
    INGEST_TOKEN="$(cat .hodivo-dev-token)"
    export INGEST_TOKEN
    ;;
esac

case "${1:-}" in
  start)
    sh scripts/local-dev.sh setup
    exec node scripts/local-dev-processes.mjs
    ;;
  setup)
    docker compose --env-file /dev/null -f compose.dev.yml up -d --wait
    pnpm exec prisma migrate deploy --config prisma7.config.ts
    DATABASE_URL="$SLAVE_DATABASE_URL" pnpm exec prisma migrate deploy --config prisma7.config.ts
    ;;
  api)
    pnpm build:web
    if [ -f .env.hodivo-dev-auth ]; then
      exec node --env-file=.env.hodivo-dev-auth --env-file-if-exists=.env.hodivo-dev-ai --env-file-if-exists=.env.hodivo-dev-razorpay --watch --import tsx src/server.ts
    fi
    if [ ! -s .hodivo-dev-auth-secret ]; then
      echo 'Run pnpm dev:local setup to generate the local auth secret.' >&2
      exit 1
    fi
    BETTER_AUTH_SECRET="$(cat .hodivo-dev-auth-secret)"
    export AUTH_ENABLED=true HODIVO_LOCAL_AUTH=1 BETTER_AUTH_SECRET
    exec node --env-file-if-exists=.env.hodivo-dev-ai --env-file-if-exists=.env.hodivo-dev-razorpay --watch --import tsx src/server.ts
    ;;
  web)
    if [ ! -f .env.hodivo-dev-auth ]; then
      export NEXT_PUBLIC_HODIVO_LOCAL_SIGN_IN=1
    fi
    exec pnpm exec next dev --webpack --hostname localhost --port 8080
    ;;
  worker)
    exec node --import tsx src/worker/sync-worker.ts
    ;;
  backfill-advertiser)
    exec node --import tsx scripts/backfill-advertiser-replica.ts
    ;;
  seed)
    pnpm exec tsx scripts/import-mock-tests.ts --v0-only
    exec pnpm exec tsx scripts/import-mock-tests.ts --http "$BACKEND_INTERNAL_URL"
    ;;
  down)
    exec docker compose --env-file /dev/null -f compose.dev.yml down
    ;;
  *)
    echo 'Usage: pnpm dev:local start|setup|api|web|worker|backfill-advertiser|seed|down' >&2
    exit 2
    ;;
esac
