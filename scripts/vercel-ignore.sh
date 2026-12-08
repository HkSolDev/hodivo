#!/bin/sh
if [ -n "$VERCEL_GIT_COMMIT_REF" ] && [ "$VERCEL_GIT_COMMIT_REF" != "main" ]; then
  exit 0
fi

BASE="${VERCEL_GIT_PREVIOUS_SHA:-HEAD^}"
git rev-parse --verify "${BASE}^{commit}" >/dev/null 2>&1 || BASE="HEAD^"
git rev-parse --verify "${BASE}^{commit}" >/dev/null 2>&1 || exit 1

if [ "$(git rev-parse "$BASE")" = "$(git rev-parse HEAD)" ]; then
  exit 1
fi

git diff --quiet "$BASE" HEAD -- \
  app \
  components \
  content/affiliates \
  frontend \
  lib \
  public \
  src/lib/affiliate-recommendations.ts \
  next.config.ts \
  proxy.ts \
  package.json \
  pnpm-lock.yaml \
  tsconfig.json \
  tsconfig.next.json \
  vercel.json \
  scripts/vercel-ignore.sh
