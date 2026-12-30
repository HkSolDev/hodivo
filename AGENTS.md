# Hodivo (hodivo.app) — project rules for AI coding assistants

## Read only what the task needs

This file holds the rules for every task. Read a file below only when its row
matches the work. Its rules are then as binding as the ones here.

| When the task involves                                          | Read                                                  |
| --------------------------------------------------------------- | ----------------------------------------------------- |
| Managing work that is not a small fix                           | [Full task pipeline](docs/agents/TASK_PIPELINE.md)    |
| Assigning work to another agent or choosing its model           | [Model routing](docs/agents/MODEL_ROUTING.md)         |
| Sources, extraction, eligibility fields, ingestion, job imports | [Ingestion rules](docs/agents/INGESTION_RULES.md)     |
| Public pages or data, SEO, or a new module imported by Next.js  | [SEO feature rules](docs/agents/SEO_FEATURE_RULES.md) |
| Correcting a published job (title, links, wrong values)         | [Admin job edit API](docs/ADMIN_JOB_EDIT_API.md)      |
| Product coding packets, releases, deployments, incident fixes   | [Release checks](docs/agents/RELEASE_CHECKS.md)       |

When handing work to a coder or reviewer, name the matching files in the brief.

## Team workflow for every task

The assistant leading the task acts as the senior engineer: it plans, assigns and
checks, and does not try to do everything itself. Pick models from
`docs/agents/MODEL_ROUTING.md`.

1. **Plan** (lead): goal, limit, proof, stop point, and what already exists.
2. **Implement** (one assigned model).
3. **Review** (a different model family): bugs, duplication, needless size.
4. **Check** (lead): run the proof, fix or send back, say who did what.

Every brief and review asks for: reuse first, DRY, the fewest clear lines, one
job per file, and folders where a thing is easy to find. A one-line fix needs no
separate implementer.

### Code rules for every teammate

Whoever assigns work puts "follow the code rules in `AGENTS.md`" in the brief,
and the reviewer checks each one.

1. **DRY:** search first and reuse what exists. One rule or calculation lives in
   one place. Do not invent what the platform, standard library or an installed
   dependency already does.
2. **Ponytail (simplest thing that works):** no code for needs we do not have,
   no abstraction with one user, the smallest clear diff, delete what is dead.
3. **Comments:** explain only the why that the code cannot show: a decision, a
   limit, a workaround.
4. **Docs:** in the same pull request, record in the area's doc what changed,
   why it was done that way, and what is still missing.
5. **Efficient as well as clean:** pick a suitable algorithm and data structure.
   No database query or request inside a loop, filter and limit in the database,
   and do not send or render what nobody sees. Measure before adding caches or
   other machinery.
6. **Learn from the best:** for a new feature or screen, see how strong products
   and open-source projects do it. Take the ideas, not their code, and record
   what was borrowed.

## Multi-agent coordination

Before coordinated agent work, read `docs/AGENT_CONTRACT_PROTOCOL.md` and the
concrete boundary contracts in `docs/contracts/README.md`, then the coordinator's
batch record. Implementers must follow the frozen contracts and
must not revise shared semantics, schemas or acceptance checks unilaterally.
Report mismatches to the main coordinator; Hemant approves semantic revisions.

### Autonomous task pipeline

The manager sizes every coding request first, then picks one path. Follow any
approval boundaries already established for the task.

#### Small fix: one coder, one reviewer

A fix is small only when all of these are true:

- The cause and the exact change are known, and it touches about three files or
  fewer.
- It does not touch sign-in, payments, ad billing, personal data, eligibility
  rules, database schema, ingestion, sync, deployment, shared contracts, or
  dependencies.

For a small fix:

1. **Manager:** write a short brief with the goal, files, and how to check it.
   Skip the researcher and the full Task Packet.
2. **Coder:** assign one mid-level agent, `gemini-4-hydrogen-medium` by default.
   Do not use the strongest models or the weakest ones.
3. **Reviewer:** assign one agent from a different model family,
   `gpt-6.1-terra` by default. It reads the diff and the code around it, looks
   for bugs, edge cases, and duplicated logic, and runs the relevant tests,
   `pnpm typecheck`, `pnpm lint`, and the formatting check.
4. **Manager:** read the reviewer's report and close the task without repeating
   its checks.

If a default agent is unavailable, use another mid-level one that is allowed to
see private code. If the review finds the fix is not small, or the second
attempt still fails, move it to the full pipeline. When unsure of the size, use
the full pipeline. For small fixes, this path overrides the model choices and
delegation steps in `docs/agents/`.

#### Everything else: full pipeline

The manager follows [the full task pipeline](docs/agents/TASK_PIPELINE.md),
with separate agents for implementation and independent review.

### Assigning work to other agents

This applies without the user repeating it. Choose the path, model and level
yourself, and say in one line what you assigned.

- **Do it yourself** when handing over would cost more than the task: answering
  a question, reading a few files, or a trivial edit outside product code.
- **Otherwise pick** from [Model routing](docs/agents/MODEL_ROUTING.md). Small
  fixes keep the defaults above.
- **Brief** each agent with the goal and why, files to read (paths, not pasted
  contents), what not to touch, the commands that prove it works, and the report
  you want. It knows nothing from your conversation.
- **Ask for a short report:** what changed, commands run with their results, and
  what is unverified. Judge by the diff and output, not the claim of success.
- **Review fresh.** The reviewer gets the diff and the requirements, not the
  coder's reasoning.
- **Run in parallel** only work that does not share files or state, each writer
  in its own worktree.
- **Escalate** after two failed attempts: raise the level or change the model,
  and pass on what was tried.
- **Ask the user** before spending money, using a new provider, or doing
  anything destructive or outside the approved scope.

### Private code and models

Never give API keys, `.env` files, or proprietary business logic to
telemetry-logged models, including OpenCode Nemotron and stealth models. Use
them only for public, non-sensitive, or sanitized code.

### Required formatting check

Always run Prettier before committing or pushing any change so CI `static-checks`
never fails on formatting:

- Run `pnpm exec prettier --write <touched-files>` for edits, then verify with
  `pnpm exec prettier --check .` (or `./node_modules/.bin/prettier --check .`
  inside sandboxes where corepack blocks `pnpm`).
- Do **not** reformat unrelated dirty files outside the current task.

### Pull requests and AI review

- **No automatic AI review on pull requests.** The user's usage limit is small.
  Do not add a workflow that runs a model on every PR or push. Review a PR only
  when the user asks in chat. `@claude` mentions stay available on demand.
- **Keep checks green before pushing.** Run the formatting check on every file in
  the PR, including files generated by tools such as `/install-github-app`. After
  opening or updating a PR, look at its checks and report any failure.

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

When someone asks how to sign in locally, direct them to
[Local sign-in](http://localhost:8080/api/auth/local-sign-in) and tell them to
select **Continue as Local Student**. Google sign-in is optional. If the local
stack is down, point them to the [startup commands](docs/LOCAL_DEVELOPMENT.md#start-a-development-session).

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
- Scraping: Python with HTTPX and BeautifulSoup; pdfplumber for PDFs
- Database: PostgreSQL + Prisma ORM
- AI: direct LLM API calls (Gemini Flash-Lite / GPT-4o-mini class), structured
  output / function-calling mode — NOT free-text parsing
- Matching: plain SQL / rule-based filtering. No vector DB, no embeddings,
  no LangChain/LangGraph until a real multi-step flow demands it — do not add
  these speculatively.
- Hosting (see the [AWS deployment runbook](docs/AWS_EC2_DEPLOYMENT.md)):
  - `hodivo.app` and `api.hodivo.app` go through a Cloudflare Tunnel to one AWS
    EC2 server (`t4g.small`, Mumbai) running Docker Compose: frontend, API, sync
    worker, replica database, and two Redis instances.
  - Neon PostgreSQL is the primary write database. Scraping and AI extraction
    run on `akash9568`, not on EC2.
  - Merging app changes to `main` deploys to production automatically. Prisma
    migrations and `docker-compose.prod.yml` changes do not; apply them by hand.
  - Cloud Run, Vercel, and Coolify are no longer the live origin.

## Division of labor: LLM vs code

- LLM extracts structured facts from messy text ONCE per notification.
- Code (plain deterministic comparisons) decides eligibility EVERY time a
  user checks. Never have the LLM compute eligibility itself — that's
  arithmetic/logic, not language understanding, and must be exact.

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

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
