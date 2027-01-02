FROM node:24-alpine AS build
WORKDIR /app
RUN corepack enable

# Frontend build does not need Prisma generation or backend credentials.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY next.config.ts tsconfig.next.json ./
COPY app ./app
COPY components ./components
# The whole folder, so a new one cannot be forgotten and break the live build.
COPY lib ./lib
COPY src/lib/exam-update-redirects.ts ./src/lib/exam-update-redirects.ts
COPY src/lib/indexnow.ts ./src/lib/indexnow.ts
COPY src/lib/rate-limit.ts ./src/lib/rate-limit.ts
COPY src/lib/visitor-ip.ts ./src/lib/visitor-ip.ts
COPY src/lib/job-slug.ts ./src/lib/job-slug.ts
COPY src/lib/corporate-jobs/job-types.ts ./src/lib/corporate-jobs/job-types.ts
COPY src/lib/corporate-jobs/role-slug.ts ./src/lib/corporate-jobs/role-slug.ts
COPY src/lib/corporate-jobs/visibility.ts ./src/lib/corporate-jobs/visibility.ts
COPY src/lib/corporate-jobs/types.ts ./src/lib/corporate-jobs/types.ts
COPY src/lib/notify-jobs-revalidation.ts ./src/lib/notify-jobs-revalidation.ts
COPY src/lib/affiliate-recommendations.ts ./src/lib/affiliate-recommendations.ts
COPY src/lib/mock-tests.ts ./src/lib/mock-tests.ts
COPY src/lib/mock-translations.ts ./src/lib/mock-translations.ts
COPY src/lib/mock-question-text.ts ./src/lib/mock-question-text.ts
COPY src/lib/mock-history.ts ./src/lib/mock-history.ts
COPY src/lib/mock-practice.ts ./src/lib/mock-practice.ts
COPY src/lib/mock-test-display.ts ./src/lib/mock-test-display.ts
COPY src/lib/mock-test-nat.ts ./src/lib/mock-test-nat.ts
COPY src/lib/mock-test-diagrams.ts ./src/lib/mock-test-diagrams.ts
COPY src/lib/mock-test-rules.ts ./src/lib/mock-test-rules.ts
COPY src/lib/mock-test-timed-demo.ts ./src/lib/mock-test-timed-demo.ts
COPY src/lib/mock-ai/types.ts ./src/lib/mock-ai/types.ts
COPY content/affiliates ./content/affiliates
COPY content/exam-papers/ssc-gd-2025-02-07-shift-1.json ./content/exam-papers/
COPY content/mock-tests/rules ./content/mock-tests/rules
COPY proxy.ts ./proxy.ts
COPY frontend ./frontend
COPY public/css ./public/css
COPY public/job-logos ./public/job-logos
COPY public/ads.txt ./public/ads.txt
COPY public/auth.md ./public/auth.md
COPY public/llms.txt ./public/llms.txt
COPY public/study-planner-*.webp ./public/
COPY public/prepare-file ./public/prepare-file

# Next serializes API rewrites at build time; use the stable private API alias.
ARG BACKEND_INTERNAL_URL=http://aptus-api:8080
ENV BACKEND_INTERNAL_URL=$BACKEND_INTERNAL_URL NEXT_TELEMETRY_DISABLED=1
RUN pnpm next:build

FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000 \
    BACKEND_INTERNAL_URL=http://aptus-api:8080
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/content/affiliates ./content/affiliates
COPY --from=build --chown=node:node /app/content/mock-tests/rules ./content/mock-tests/rules
RUN mkdir -p /app/.next/cache && chown node:node /app/.next/cache
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/how-it-works').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
