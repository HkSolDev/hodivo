# Hodivo (hodivo.app) — project rules for AI coding assistants

## Multi-agent coordination

Before coordinated agent work, read `docs/AGENT_CONTRACT_PROTOCOL.md` and the
concrete boundary contracts in `docs/contracts/README.md`, then the coordinator's
batch record. Implementers must follow the frozen contracts and
must not revise shared semantics, schemas or acceptance checks unilaterally.
Report mismatches to the main coordinator; Hemant approves semantic revisions.

### Mandatory delegation

Use the four available roles by demonstrated fit: one coordinator and up to
three delegated agents. The coordinator must delegate authorized implementation,
routine testing, Docker and local database checks, and browser verification.
Assign implementation and independent verification to different agents.

- Assign schema, migrations, and local PostgreSQL or Docker verification to
  Daria or an available agent with equivalent experience. Prefer Gemini Helium
  for focused checks when available.
- Assign import validation, persistence, Redis sync, and API wiring to a backend
  agent with experience in those paths.
- Assign independent review and regression checks to a different agent. Prefer
  a free OpenCode model such as Nemotron for scoped reviews when available.
- The primary assistant owns scope, assignments, review of reported evidence,
  and integration. Use the delegated results without repeating routine checks.

Check agent and model availability before assigning work. If an assignment is
blocked, reassign it to another suitable agent or approved model. The primary
assistant may run a check only when delegated options are unavailable or a
specific finding needs direct confirmation. Report that exception and why.

### Autonomous task pipeline

Run this pipeline on every coding request. Refine the task before making code
changes and follow any approval boundaries already established for the task.

1. **Refine the request.** Write a Task Packet with the exact goal, acceptance
   criteria, relevant files, existing patterns, types and helpers to reuse, and
   explicit out-of-scope boundaries.
2. **Assign a researcher when needed.** Have the researcher scan the repository
   for reusable code and established conventions. Fold the findings into the
   Task Packet before assigning implementation.
3. **Assign an executor.** Give the coding agent only the refined Task Packet
   and the `AGENTS.md` rules. Include the baseline and applicable contract
   references in the packet.
4. **Assign a fresh reviewer.** Give a different agent the `git diff` and the
   `AGENTS.md` rules. Ask it to check for duplicated logic, dead code, and edge
   cases. Assign confirmed fixes to the executor. Have the reviewer recheck the
   final diff, run `pnpm typecheck` and `pnpm lint`, and report the results.

### Parallel review and verification

Use free OpenCode models or AGY Gemini models for scoped review and verification
to conserve the primary assistant's usage. When OpenCode hits a provider-wide
limit, switch to AGY `gemini-4-hydrogen-medium` for implementation or deeper
review and `gemini-helium-medium` for focused tests, browser preview checks,
or a second review. Use OpenCode `opencode/nemotron-3.5-lightning-free` or
`opencode/nemotron-3.5-super-vl-free` for scoped checks when available. Model
availability and rate limits can change.

#### AGY model selection

Run `agy models` before assigning work through Antigravity (AGY). Use the
exact model ID with `agy --model <model-id>` and pass the scoped Task Packet.
When the user names a model, use it if available. Otherwise select by task fit.

| Model                    | AGY model ID                   | Suggested assignment                                           |
| ------------------------ | ------------------------------ | -------------------------------------------------------------- |
| Gemini Neon Medium       | `gemini-4-neon-medium`         | Cross-cutting implementation or design review                  |
| Gemini Carbon Medium     | `gemini-4-carbon-medium`       | Backend implementation or integration review                   |
| Gemini Helium Medium     | `gemini-helium-medium`         | Focused edits, browser checks, and regression verification     |
| Gemini Hydrogen Medium   | `gemini-4-hydrogen-medium`     | Implementation planning, coding, and deeper review             |
| Orchestrator (Neon)      | `gemini-pro-orchestrator-neon` | Coordination for an explicitly delegated multi-step assignment |
| Claude Opus 5.5 Medium   | `claude-opus-5-5-medium`       | Complex design or independent review                           |
| Claude Sonnet 5.5 Medium | `claude-sonnet-5-5-medium`     | Scoped implementation or independent review                    |

#### Codex (ChatGPT) model selection

Use `codex exec -m <model-id>` (or `codex exec review`) for scoped verification
and independent review. Default to the lightest model that fits the task to
preserve usage limits; escalate to stronger models only when the task needs
deeper cross-cutting reasoning. Latest models from the Codex model picker:

| Model         | Codex model ID  | Strong points (best for)                                                                                             | Weak points (avoid for)                                                                           | Limit guidance                                                     |
| ------------- | --------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| GPT-6.3 Astra | `gpt-6.3-astra` | Complex cross-cutting reviews, architecture tradeoffs, security/concurrency audits, and hard root-cause debugging    | Routine formatting, small single-file diffs, and simple test runs (wastes quota and adds latency) | **Reserve** — use last, only for high-risk or multi-layer problems |
| GPT-6.2 Sol   | `gpt-6.2-sol`   | Balanced implementation verification, multi-file code review, contract/schema checks, and edge-case analysis         | Very large sprawling rewrites or trivial typo/lint checks where lighter tiers suffice             | **Primary workhorse** for medium-to-large reviews and verification |
| GPT-6.1 Terra | `gpt-6.1-terra` | Scoped checks, targeted module reviews, regression verification, and checking focused diffs against a Task Packet    | Ambiguous architecture decisions or cross-service design audits spanning many subsystems          | **Default for scoped reviews** — strong accuracy-to-limit ratio    |
| GPT-6 Luna    | `gpt-6-luna`    | Fast lightweight checks, quick sanity passes, checklist validation, doc/schema consistency, and small targeted fixes | Deep security reviews, complex state/race debugging, or nuanced multi-file refactors              | **Cheapest / fastest** — try first for simple, bounded tasks       |

Older Codex models available in the submenu when needed: `gpt-6.2-astra`,
`gpt-6.2-sol-work`, `gpt-6.1-sol`, `gpt-6-astra`, `gpt-6-sol`, and `gpt-6`
(avoid `gpt-5.6*` models retiring on December 23).

#### OpenCode model selection

Verify currently available models before dispatching (`opencode models`, noting
provider-wide limits and clean-profile catalogue drift). Start with free models
for scoped work to conserve paid/primary quotas, and inspect actual diffs and
test outputs rather than relying on model claims.

| Model                       | OpenCode model ID                      | Strong points (best for)                                                                                                            | Weak points (avoid for)                                                                                                                                | Limit / availability note                                      |
| --------------------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| Nemotron 3.5 Lightning Free | `opencode/nemotron-3.5-lightning-free` | Fast, free scoped diff reviews, checklist checks, simple bug spotting, and targeted regression review                               | Large multi-file implementations, deep security audits, or open-ended architecture design                                                              | **Free — first pick** for quick scoped reviews when available  |
| Nemotron 3.5 Super VL Free  | `opencode/nemotron-3.5-super-vl-free`  | Free vision/layout checks, screenshot or diagram reviews, UI/visual inspection, and medium scoped reviews                           | Heavy backend refactors, complex SQL/Prisma migrations, or multi-step autonomous coding loops                                                          | **Free** — best OpenCode choice for visual/UI/PDF-image checks |
| GLM 5.3 Flash Free          | `opencode/glm-5.3-flash-free`          | Scoped single-module implementation, API/tool wiring, additive schema edits, and straightforward tests (used on typing/tools lanes) | Large multi-file generations (can hit output-length truncation or stall on long runs); always keep Task Packets small                                  | **Free** — split tasks into small slices before assigning      |
| DeepSeek V4 Flash Free      | `opencode/deepseek-v4-flash-free`      | Independent read-only code review, edge-case hunting, contract audits, and boundary checks (strong reviewer companion to GLM)       | Large unguarded code generation (can hit length caps); avoid the older cached `opencode/deepseek-v4.1-flash-free` alias if missing in clean catalogues | **Free** — best OpenCode independent reviewer                  |

_Caution from repo history (`docs/agent-progress/typing-exam-dispatch-20261113.md`):_
avoid MiniMax for large full-UI generations or strict no-tools artifact tasks
(it stalled/returned no code and ignored no-tools constraints during the typing
exam trial). Also remember OpenCode hits provider-wide rate limits periodically;
when it does, switch to AGY `gemini-helium-medium` (focused checks) or
`gemini-4-hydrogen-medium` (implementation/deeper review), or Codex
`gpt-6-luna` / `gpt-6.1-terra`.

#### Quick task-to-model routing (save limits)

- **Simple checklist, doc, or single-file sanity check:** OpenCode `nemotron-3.5-lightning-free` → Codex `gpt-6-luna` → AGY `gemini-helium-medium`
- **Visual / screenshot / diagram inspection:** OpenCode `nemotron-3.5-super-vl-free` → AGY `gemini-helium-medium`
- **Scoped implementation (small Task Packet):** OpenCode `glm-5.3-flash-free` → AGY `gemini-helium-medium` / `gemini-4-hydrogen-medium`
- **Independent diff / contract / edge-case review:** OpenCode `deepseek-v4-flash-free` → Codex `gpt-6.1-terra` → Codex `gpt-6.2-sol`
- **Complex cross-cutting / security / hard debugging:** Codex `gpt-6.3-astra` or AGY `claude-opus-5-5-medium` / `gemini-4-neon-medium`

For headless Codex calls, note that sandboxed environments may block `~/.codex`
and outbound network, requiring approved unsandboxed execution.

For headless reviews, use `--mode plan --print` with the relevant source or
diff supplied directly when terminal tools are unavailable. For implementation,
use `--mode accept-edits` in the assigned worktree and give the agent the
approved scope and verification commands. If a required headless tool is
blocked, report the blocker and switch to an available scoped workflow.

Run independent work in parallel. Assign each reviewer the relevant diff or
commit, acceptance checks, and exact local commands. Keep review read-only.
For delegated implementation, give each implementer a separate worktree and
non-overlapping paths under the coordination protocol above. Use separate ports
or isolated fixtures when concurrent checks could interfere. Recheck the final
diff if implementation changed after a review started.

Wait for each reviewer to report findings and the checks it actually ran.
Report the model, commands, and outcomes. Distinguish code review from automated
tests and browser results. Apply the mandatory delegation rule to remaining
checks.

## Security and change checklist

Follow the project-wide, always-on rules in
`.cursor/rules/aptus-coding-safety.mdc` for scope, security, privacy, quality,
and the required checklist. Keep this file's Hodivo-specific architecture and
learning guidance in force as well.

## Coding rules and definition of done

- **Reuse first.** Before building a component, helper, API call, or style, look
  for an existing implementation. If equivalent logic appears in two or more
  files, put it in one shared module in the owning layer. Use the existing
  `src/lib/` conventions for backend logic. Import shared types from their
  owning module and keep a single definition for each contract.
- **Compose small components.** Keep new components under 150 lines. Compose
  pages from existing UI primitives and keep data fetching and business rules
  in the appropriate data or domain modules. Follow the nearest existing
  implementation and `docs/CODING_STANDARD.md`. For example, see
  `components/jobs/job-card.tsx` for cards and `frontend/api.ts` for API access.
- **Keep types and errors explicit.** Never use `any` in TypeScript. Use
  `unknown` and narrow it at input boundaries. Handle or propagate errors and
  avoid empty `catch` blocks.
- **Ask before adding dependencies.** Get approval before installing a new
  npm package.
- **Verify before handoff.** Run `pnpm typecheck` with zero errors and
  `pnpm lint --max-warnings=0`. Review your own `git diff` for unused imports,
  dead code, and duplicated logic. Run the relevant tests and report results.

## Local development and release verification

Use the isolated stack in [Local Development](docs/LOCAL_DEVELOPMENT.md) for
all feature work, bug reproduction, imports, and development testing. Use local
API, PostgreSQL, Redis, worker, and auth with fixtures or synthetic data. Keep
production endpoints and credentials out of development runs. Confirm the
affected flow and focused tests locally before any authorized production change.
Follow the deployment runbook and report local verification and live results
separately.

### Production readiness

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

When someone asks how to sign in locally, direct them to
[Local sign-in](http://localhost:8080/api/auth/local-sign-in) and tell them to
select **Continue as Local Student**. Google sign-in is optional. If the local
stack is down, point them to the [startup commands](docs/LOCAL_DEVELOPMENT.md#start-a-development-session).

## Required sync-worker rollout check

Before replacing the production sync worker, verify the candidate image starts
`src/worker/sync-worker.ts` and uses a worker-specific startup command. The API's
`/health` response only proves the HTTP server is up. Verify the running worker
command, its Redis listener, and consumer-group progress before declaring the
rollout complete. Follow the
[sync-worker rollout and rollback runbook](docs/SLAVE_DB_AND_SYNC.md#production-sync-worker-rollout).

## Production database routing contract

Before changing an API route, data loader, import, worker, cache, or deployment,
read [Slave DB Read Split & Event-Driven Sync](docs/SLAVE_DB_AND_SYNC.md).

- User-facing application data reads use the local `prismaRead` client or a
  cache backed by it. This includes private mock-test history and resume.
  Keep authentication, mutation validation and transactions on their existing
  primary paths. Require a distinct `SLAVE_DATABASE_URL` in production.
- Write through the backend API to Neon using `prisma`. Commit a durable outbox
  event with any mutation that feeds replica reads. The Redis-driven sync worker
  applies it to `slave-db`. Preserve this event-driven flow.
- Trace wiring from `src/server.ts` → `buildApp()` → route registration →
  store. Check what passing `undefined` does. Exercise the normal startup path
  with an unreachable primary and a separate populated replica for public
  reads. For private reads, test the replica query and owner isolation separately
  from session verification.
- For a new replica-backed dataset, ship the writer/outbox and worker path,
  backfill existing rows, and verify readback before completing the rollout.
  Report committed code, local verification and live deployment separately.

## Public content discovery

Before changing public routes, publishing flows, metadata, the sitemap, or
revalidation, read [SEO Discovery Architecture](docs/SEO_DISCOVERY_ARCHITECTURE.md).
Use the admin API for publication so the outbox and worker can sync the data,
revalidate the public pages and sitemap, and submit eligible URLs to IndexNow.
Keep account pages and practice attempts outside that public submission flow.

Preserve existing SEO behavior during unrelated work, including public URLs and
redirects, canonical URLs, robots rules, sitemap coverage, metadata, structured
data, crawlable page content, internal links, and IndexNow submission. If a
requested change would alter any of these, identify the affected URLs and the
expected effect, and get approval for any SEO change outside the requested
scope. Before handoff, run the focused SEO checks and verify the affected
routes. Report live indexing separately from local checks and URL submission.

## What this is

An eligibility-matching tool for Indian government job notifications (SSC, PSU,
state PSC, banking, defence). NOT a resume-builder. A user enters education +
category + DOB, and the app tells them which live notifications they're
eligible for. Real first user: the developer's brother.

## Stack — use the best tool for each responsibility

- Python owns the offline raw-document pipeline when it is the better tool:
  fetch/scrape, PDF/text parsing, text-window selection, structured LLM
  extraction, source-grounding validation, and deduplication.
- Node.js + TypeScript owns the application side: the internal ingestion API,
  Prisma/PostgreSQL writes, deterministic eligibility matching, and the web
  server. Python sends only finished, validated structured JSON to TypeScript.
- Package manager: pnpm
- Scraping: Cheerio (static HTML) + Playwright (JS-heavy pages)
- Database: PostgreSQL + Prisma ORM
- AI: direct LLM API calls (Gemini Flash-Lite / GPT-4o-mini class), structured
  output / function-calling mode — NOT free-text parsing
- Matching: plain SQL / rule-based filtering. No vector DB, no embeddings,
  no LangChain/LangGraph until a real multi-step flow demands it — do not add
  these speculatively.
- Hosting (see the [deployment runbook](docs/VERCEL_AND_TUNNEL_DEPLOYMENT.md)): Cloudflare → Google Cloud Run (`hodivo-frontend-preview`, `asia-south1`) as primary `hodivo.app` origin, Vercel (`hodivo-main`) as mirror + Coolify/Docker on `akash9568` (`aptus-api`, `hodivo-sync-worker`, `hodivo-slave-db`, `hodivo-redis-public`, fallback `aptus-frontend`) + Neon PostgreSQL (writes)

## Hard rules for extraction schema

- Every eligibility field that's a number (marks %, age, years) must be its
  own numeric field — never buried inside a text sentence — so matching code
  can do direct comparisons.
- Every field must allow null/not-specified. Never let the LLM guess a
  default (e.g. inferring "General" category when unstated). Null means
  "verify manually," not a hard yes/no.
- category_relaxation_applies is a boolean per notification — some job types
  (e.g. Army) give zero category relaxation. Never assume one uniform rule
  applies across all notification types.

## Division of labor: LLM vs code

- LLM extracts structured facts from messy text ONCE per notification.
- Code (plain deterministic comparisons) decides eligibility EVERY time a
  user checks. Never have the LLM compute eligibility itself — that's
  arithmetic/logic, not language understanding, and must be exact.

## Scope discipline

- v1 = 1-2 real sources only. Do not scrape "all of India" — expand one
  source at a time, only after the current one works end-to-end.
- One small site-specific "fetch" script per source (HTML scrape or PDF
  download — either way, output plain text) feeding one shared LLM "extract"
  function. Adding a source later = one small fetch script, not a rebuild.

## v1 architecture (decided)

```
cron → Python source adapter → fetch raw text → hash check → changed?
                                                   no  → skip
                                                   yes → Python LLM extraction
                                                         → Python validation/dedup
                                                         → TS /api/internal/ingest
                                                         → Postgres: notifications table
Postgres: notifications → web form (edu/category/DOB) → SQL filter → matches + URLs
```

- Scraping/extraction runs on a schedule (cron), never on a user request —
  N users just read the same pre-populated Postgres table.
- Change detection: hash the raw fetched content per source and skip LLM
  extraction if the hash is unchanged. Postgres stores this hash. Redis serves
  the production sync stream and application caches.
- Before sending PDF/HTML text to the LLM: trim it. Keyword-search for
  section headers (Eligibility, Age Limit, Educational Qualification,
  Category) and slice out just that window — don't send full 100+ page
  documents. No RAG/embeddings/vector DB for this; it's one document, not
  search across many.
- `/api/internal/ingest` receives only clean structured posts after Python
  extraction. It is a persistence boundary, not an extraction step.
- This is not an "agent" product — no MCP, no LangChain/LangGraph, no
  autonomous tool loop. It's a script pipeline + a plain matching query.

## Job import & official-source lookup rule

- When preparing or importing researched jobs via `scripts/import-researched-jobs.mjs`,
  verify that every post has `officialPostedDate` (`official_posted_date`),
  `locations` (city/state or `"All India"`), `employment_type`, `pay`,
  `applicationLastDate`, and official links (never third-party aggregators).
- If any of these fields are missing or `null` in pasted user input, search the
  official recruitment notice or official board website on the internet to fill
  them accurately; if still unverified, leave `null` and never guess.

## How to work with this developer

- He is a 2.5-year fullstack/backend dev (Solana/Rust background) learning
  AI/ML just-in-time, only as the project needs it — do not front-load theory
  he hasn't asked for.
- Keep generated code SHORT per step — one small, self-contained piece at a
  time. He wants to read and verify every line, not review long AI-generated
  blocks he'd be tempted to accept unread. If a change is genuinely large,
  split it into stages rather than one big diff.
- Explain what changed and why in plain terms before/alongside the code.
- Priority is real usefulness for his brother, not resume/portfolio polish —
  never trade working functionality for demo polish.
- Keep responses concise; he is time-constrained (active job search alongside
  this build).

## Test-first development (TDD) workflow

For bug fixes and behavior changes, work test-first:

1. **Write failing regression tests first** (asserting the public contract)
   before editing the implementation.
2. **Run the tests on the current code** and record the expected vs. actual
   outcome for each failure (red).
3. **Make the smallest implementation change** that satisfies those
   expectations while keeping existing tests intact.
4. **Re-run the full relevant test suite and focused ESLint**, report the
   before-and-after results concisely, and pause at the agreed step boundary.

## SEO & Public Feature Discovery Rule

Every new public Hodivo feature must follow `docs/SEO_DISCOVERY_ARCHITECTURE.md`:

- **API-First Data Ingestion & Indexing Rule:** Whenever adding or updating public data (jobs, exam updates, previous-year papers, or mock tests), always call the backend/admin HTTP API (`/api/internal/ingest`, `/api/admin/import-mock-tests`, etc.) thoroughly rather than bypassing it with direct DB/SQL writes. That ensures `SyncOutbox` → `src/worker/sync-worker.ts` → `slave-db` → `src/lib/notify-jobs-revalidation.ts` (Next.js ISR + `/sitemap.xml`) → `submitIndexNowUrls` (`src/lib/indexnow.ts`) runs automatically on every change.
- **Read-Split & Caching Invariant:** Public GET endpoints (`/api/jobs*`, `/api/papers*`, `/api/exam-updates*`, `/api/mock-tests*`, `/api/typing/*`) must read from `SLAVE_DATABASE_URL` (`prismaRead`) + Redis, never Neon. Keep public catalogue pages (`/mock-tests`, `/mock-tests/[examKey]`, `/papers*`, `/jobs/[id]`) cacheable via explicit ISR (`revalidate` + `/api/revalidate-jobs`), while keeping interactive practice execution (`[setSlug]` attempts), `/profile`, `/saved`, `/results`, and `/api/auth/*` session-gated and `no-store`.
- Declare its route family, indexability, sitemap, IndexNow, and Google Indexing API eligibility in `lib/seo-registry.ts`.
- Provide unique metadata, canonical URL (`https://hodivo.app/...`), and crawlable server-rendered HTML without login gates (keep private execution/attempts session-gated). Do **not** set `metadataBase` on `app/layout.tsx` (Next.js strips the trailing `/` on `https://hodivo.app/` and breaks canonical tests).
- Preserve `public/ads.txt`, `app/indexnow-key.txt/route.ts`, `app/robots.ts`, and `app/sitemap.ts`; keep `INDEXNOW_ENABLED=false` in all preview, development, and fallback services.
- **Docker Build Parity:** Whenever Next.js (`app/`, `components/`, `proxy.ts`) imports a new module under `lib/`, `src/lib/`, or `content/`, add the matching `COPY` instruction to `deployment/frontend.Dockerfile`.
- Wire content mutations through `SyncOutbox` → `src/worker/sync-worker.ts` → `src/lib/notify-jobs-revalidation.ts` for ISR + `/sitemap.xml` + IndexNow.
- Never submit non-`JobPosting` educational pages (mock tests, papers, exam updates, typing) to Google's Indexing API.

## Learning continuity

- For missed recruitments, failed worker runs, or job publication, follow
  [the worker recovery runbook](docs/WORKER_RECOVERY_AND_PUBLICATION.md#manual-recovery-of-missed-recruitments).

- Always read `docs/CODING_STANDARD.md` before implementation or review. It
  records the assistant-implements/developer-reviews agreement for auth,
  naming, comments, skill use, verification and context-reset procedure.

- Read `docs/PRODUCT_CHECKPOINT.md` before proposing or starting new product
  features. Work on one stage at a time; park ideas that belong later.
- Read `docs/LEARNING_PLAN.md` for the developer/assistant ownership split and
  task-boundary reminders. Read `docs/PROJECT_OVERVIEW.md` for the dated
  implementation snapshot; verify code before assuming its status is current.
- The developer practises core decisions and logic; the assistant provides
  agreed boilerplate, hints, review, and tests. Explicit requests for full
  implementation override that default, but still explain and verify the work.

</content>

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
