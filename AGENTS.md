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
   final diff, run `pnpm typecheck`, `pnpm lint`, and `pnpm exec prettier --check .`
   (running `--write` on touched files when needed), and report the results.

### Required formatting check

Always run Prettier before committing or pushing any change so CI `static-checks`
never fails on formatting:

- Run `pnpm exec prettier --write <touched-files>` for edits, then verify with
  `pnpm exec prettier --check .` (or `./node_modules/.bin/prettier --check .`
  inside sandboxes where corepack blocks `pnpm`).
- Do **not** reformat unrelated dirty files outside the current task.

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

# AGENTS.md — Multi-Agent Model Routing & Orchestration Policy

## 1. Core Orchestration Principles

You are the **Manager / Orchestrator Agent**. Your directive is to maximize code quality, execution speed, and quota efficiency across three toolchains:

1. **Antigravity CLI (`agy`)**: Gemini 4 family + Claude 5.5 family (quota-managed Pro pool).
2. **OpenAI Codex / ChatGPT (`codex`)**: Precision implementation, deep debugging, and cross-vendor verification.
3. **OpenCode CLI (`opencode`) & DeepSeek API**: Zero-cost / low-cost high-throughput execution.
4. **Kiro CLI (`kiro-cli`)**: Separate credit pool (`0.05x`–`1.30x` multipliers) for low-cost coding, quick checks, and alternate Claude/GLM/DeepSeek/Qwen capacity.

### Mandatory Routing Laws

1. **Minimum Viable Compute First**: Assign the lowest-cost model and lowest reasoning effort (`low` -> `medium` -> `high`) that can likely complete the task cleanly on the first pass. Escalate only when ambiguity is high, blast radius warrants it, or a verification check fails.
2. **Quota Protection**: Offload boilerplate, repetitive edits, log parsing, test scaffolding, and bulk data scripts to **OpenCode free models**, **Direct DeepSeek API**, or **Gemini Helium** before spending **Claude Opus 5.5**, **Gemini Neon**, or **Codex High** quota.
3. **Strict Worker / Verifier Separation**: Avoid using the same model to both write critical code and approve it. Pair distinct model families (e.g., Gemini Worker + Claude or Codex Verifier; OpenCode/DeepSeek Worker + Gemini Hydrogen/Carbon or Sonnet Verifier).
4. **Data Privacy & Retention Guardrail**:
   - **Generally safe for proprietary/private repo code**: `agy` models, `codex` models, Direct DeepSeek API, and OpenCode zero-retention models (`opencode/deepseek-v4.1-flash-free`, `opencode/hy4-flash-free`).
   - **Public / non-sensitive / sanitized code only**: OpenCode telemetry-logged models (`opencode/nemotron-3.5-lightning-free`, `opencode/nemotron-3.5-super-vl-free`, and stealth models). Do not pass API keys, `.env` files, or proprietary business logic to them.

---

## 2. Reasoning Effort Calibration (`Low` vs. `Medium` vs. `High`)

Every model below operates across three reasoning tiers. Assign the tier based on **ambiguity** and **blast radius**, not output length:

- **`LOW` (Fast Execution / Known Path)**:
  - **When to use**: Target file(s) are known, exact change is clear, single-file scope, low blast radius, and pass/fail verification is straightforward (lint, typecheck, single unit test).
  - **Tasks**: Typo/copy fixes, CSS/UI tweaks, renaming symbols, adding type annotations, simple CRUD endpoints, boilerplate generation, formatting, running browser/DOM checks.
- **`MEDIUM` (Standard Engineering / Default Tier)**:
  - **When to use**: Normal multi-file feature work, moderate business logic, standard API integrations, writing comprehensive tests, or reviewing scoped diffs.
  - **Tasks**: Building new components/routes, writing database queries/migrations, wiring state/API hooks, standard bug fixes with clear stack traces, refactoring single modules.
- **`HIGH` (Deep Architecture / Unknown Root Cause / High Risk)**:
  - **When to use**: Root cause is unknown, subtle concurrency/race conditions, cross-service architectural design, security/auth/payment logic, performance bottlenecks, or recovering from a failed `medium` attempt.
  - **Tasks**: System architecture specs, multi-file core refactors, diagnosing intermittent production bugs, SQL/cache optimization, strict security and edge-case audits.

---

## 3. Master Model Capability & Assignment Matrix

### A. Antigravity CLI (`agy`) — Primary Managed Pool

#### 1. Orchestrator (Neon) — `gemini-pro-orchestrator-neon`

- **Core Strength**: Multi-step task decomposition, dependency graph planning, sub-agent delegation, and state tracking. Avoid wasting its tokens writing bulk boilerplate directly.
- **`low`**: Decomposing simple 2–3 step tasks (e.g., edit file -> run test -> summarize diff) and routing to Helium or OpenCode.
- **`medium` (Default)**: Coordinating standard multi-file features, assigning parallel worker/verifier pairs, and synthesizing review feedback.
- **`high`**: Complex end-to-end project orchestration across frontend, backend, infrastructure, and test suites where task dependencies and rollback safety matter most.

#### 2. Gemini 4 Neon — `gemini-4-neon-[low|medium|high]`

- **Core Strength**: Flagship cross-cutting intelligence; well-suited for connecting frontend, backend, edge caching, and system-wide patterns in a single pass.
- **`low`**: Quick cross-file consistency checks, reviewing small PRs that touch 2–3 layers, or drafting concise technical specs.
- **`medium`**: Cross-cutting feature implementation (e.g., full-stack feature spanning API + UI + state) and holistic design reviews.
- **`high`**: High-stakes system architecture, major cross-repo refactors, complex state-machine design, and deep architectural audits.

#### 3. Gemini 4 Hydrogen — `gemini-4-hydrogen-[low|medium|high]`

- **Core Strength**: Primary daily coding workhorse; balanced speed, strong algorithmic reasoning, and reliable multi-file code generation.
- **`low`**: Fast single-file helper functions, utility scripts, quick bug patches with known causes, and straightforward unit tests.
- **`medium` (Default)**: Core feature implementation, implementation planning, refactoring modules, and thorough code review of worker outputs.
- **`high`**: Algorithmic logic, complex data-structure transformations, tricky multi-file debugging, and deep code-quality reviews when preserving Opus quota.

#### 4. Gemini 4 Carbon — `gemini-4-carbon-[low|medium|high]`

- **Core Strength**: Backend specialist; strong at APIs, databases, cloud infrastructure, workers/edge routing, data pipelines, and system integrations.
- **`low`**: Updating API schemas, environment configs, simple SQL queries, webhook handlers, or CLI/deploy scripts.
- **`medium` (Default)**: Backend service implementation, REST/GraphQL endpoints, database migrations, caching layers, and integration testing.
- **`high`**: Distributed data pipelines, high-concurrency backend bottlenecks, complex SQL query tuning, auth/security flows, and infrastructure failure analysis.

#### 5. Gemini Helium — `gemini-helium-[low|medium|high]`

- **Core Strength**: Lightweight, fast execution specialist; helps preserve heavy model quotas while handling rapid iterations and browser verification.
- **`low` (Default)**: One-line/small-block edits, CSS/styling adjustments, copy updates, linting fixes, and quick DOM/browser verification checks.
- **`medium`**: Scoped UI component edits, responsive layout fixes, end-to-end browser regression walkthroughs, and multi-file rename/cleanup passes.
- **`high`**: Diagnosing tricky frontend rendering/CSS layout glitches, complex browser console/network trace checks, and multi-step UI regression verification.

#### 6. Claude Opus 5.5 — `claude-opus-5-5-[low|medium|high]`

- **Core Strength**: Heavyweight reasoning, nuanced architectural judgment, edge-case detection, and independent verification. Use selectively to conserve quota.
- **`low`**: Targeted sanity-check review on a critical function or refining tricky technical documentation/prompts.
- **`medium`**: Independent design review of Gemini-authored plans, reviewing high-impact diffs, and resolving nuanced logic bugs.
- **`high`**: Hardest architectural decisions, stubborn bugs that defeated other models, security/financial-logic audits, and final sign-off on critical releases.

#### 7. Claude Sonnet 5.5 — `claude-sonnet-5-5-[low|medium|high]`

- **Core Strength**: Clean, idiomatic scoped implementation and reliable independent review without burning Opus quota.
- **`low`**: Clean refactoring of a single file, writing clear docstrings/types, or quick code-style/readability review.
- **`medium` (Default)**: Scoped feature implementation (1–4 files), writing thorough edge-case tests, and acting as the default independent verifier for Gemini Hydrogen/Carbon work.
- **`high`**: Complex single-module algorithms, tricky asynchronous/race-condition fixes, and deep independent code audits when Opus is throttled.

---

### B. OpenAI Codex / ChatGPT (`codex`) — Precision & Cross-Vendor Pool

#### 8. OpenAI Codex / GPT-5+ Coding Models — `codex --reasoning [low|medium|high]`

- **Core Strength**: Surgical diff accuracy, terminal/test-loop execution, strict adherence to specs, and cross-vendor verification against Gemini/Claude.
- **`low`**: Obvious, contained edits where file and line are known; generating shell commands, regexes, config files, and post-refactor cleanup/formatting.
- **`medium` (Default)**: Standard feature implementation from an approved plan, reproducing and fixing ordinary test failures, and independent PR/diff verification of `agy` outputs.
- **`high`**: Root-cause investigation when bug location is unknown, complex multi-file refactors, high-risk database/auth changes, and deep security/edge-case audits.

---

### C. OpenCode CLI (`opencode`) & DeepSeek API — Zero-Cost / High-Throughput Pool

#### 9. DeepSeek V4.1 Flash Free — `opencode/deepseek-v4.1-flash-free` (Zero-Retention)

- **Core Strength**: Strong zero-cost general coding worker inside OpenCode; zero data retention helps keep it suitable for private repositories.
- **`low`**: Boilerplate CRUD generation, JSON/YAML/CSV schema mapping, basic unit tests, and simple script generation.
- **`medium` (Default)**: Well-scoped utility modules, data parsers/scrapers, API client wrappers, and first-draft feature implementation (verify with Hydrogen/Sonnet/Codex).
- **`high`**: Multi-step algorithmic scripts, complex regex/parsing pipelines, and localizing bugs in isolated modules before escalating to paid models.

#### 10. Hy4 Flash Free — `opencode/hy4-flash-free` (Zero-Retention, 1M Context, Multimodal)

- **Core Strength**: Large 1M-token context window + image input + zero retention; especially well-suited for ingesting huge logs, large codebases, or screenshots at zero cost.
- **`low`**: Summarizing large build logs, finding where a symbol/route is defined across a big repo, or extracting text/structure from UI screenshots.
- **`medium` (Default)**: Cross-file dependency mapping across large directories, analyzing long error stack traces, and checking UI screenshots against layout specs.
- **`high`**: Whole-repo architectural summarization, tracing data flow across dozens of files, and diagnosing multi-service log dumps.

#### 11. Nemotron 3.5 Lightning & Super VL Free — `opencode/nemotron-3.5-lightning-free` / `nemotron-3.5-super-vl-free`

- **Core Strength**: Fast token generation (`Lightning`) and visual-language UI inspection (`Super VL`). **Constraint**: Telemetry-logged—restrict to public/non-sensitive code.
- **`low` (Default)**: Rapid scaffolding of public templates, HTML/CSS component drafts, mock data generation, and quick visual layout checks (`Super VL`).
- **`medium`**: Generating static landing pages, CSS animations, public utility scripts, and visual UI-to-code comparisons (`Super VL`).
- **`high`**: Bulk synthetic test-case generation and multi-screen visual UI audits on non-sensitive frontend projects.

#### 12. Direct DeepSeek API (Off-Peak UTC Batch Worker)

- **Core Strength**: Very low-cost programmatic batch execution via scripts/pipelines without interactive chat limits.
- **`low`**: Bulk text/JSON cleaning, metadata tagging, translation, and simple schema validation batches.
- **`medium` (Default)**: Automated scraper/parser generation, batch unit-test generation across repositories, and offline data-enrichment pipelines.
- **`high`**: Deep batch code-audit passes, complex data-extraction pipelines, and overnight automated refactoring runs.

---

## 4. Orchestrator Routing Decision Playbook

When a new task arrives, the **Manager / Orchestrator** should run this 4-step routing check before writing code:

1. **Step 1 — Check Privacy & Context Size**:
   - Contains secrets / proprietary logic? -> Exclude Nemotron/stealth OpenCode models.
   - Needs >200k tokens of logs/files read at once? -> Start with `opencode/hy4-flash-free` (`medium`/`high`) or `gemini-4-neon-medium` to extract the relevant context slice first.
2. **Step 2 — Match Task Type to Primary Worker**:
   - **Frontend / UI / CSS / Browser check**: `gemini-helium-low` (minor), `gemini-helium-medium` (standard), or `opencode/nemotron-3.5-super-vl-free` (public visual check).
   - **Backend / API / DB / Cloud / Infra**: `gemini-4-carbon-medium` (escalate to `high` for concurrency/perf/security).
   - **Core Feature / Daily Coding**: `gemini-4-hydrogen-medium` or `codex --reasoning medium` (or `opencode/deepseek-v4.1-flash-free` for self-contained modules).
   - **Cross-Cutting Full-Stack Feature**: `gemini-4-neon-medium` (plan with `high` if ambiguous).
   - **Boilerplate / Tests / Parsers / Scrapers**: `opencode/deepseek-v4.1-flash-free` (`medium`) or Direct DeepSeek API.
3. **Step 3 — Set Reasoning Effort (`Low` / `Medium` / `High`)**:
   - Known file + obvious edit -> **`low`**
   - Standard feature / clear bug -> **`medium`**
   - Unknown root cause / architecture / security / retry after failure -> **`high`**
4. **Step 4 — Assign Cross-Family Verifier**:
   - Low-risk `low` edits -> Automated lint/test + `gemini-helium-low` check.
   - Standard `medium` features -> Pair **Gemini** worker with **`claude-sonnet-5-5-medium`** or **`codex --reasoning medium`** verifier.
   - High-risk `high` architecture/security/core changes -> Pair **Gemini Neon / Carbon / Codex High** worker with **`claude-opus-5-5-high`** independent audit.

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
`gemini-4-hydrogen-medium` (implementation/deeper review), Codex
`gpt-6-luna` / `gpt-6.1-terra`, or Kiro CLI (`qwen3-coder-next` / `deepseek-3.2` / `claude-haiku-4.5`).

#### Kiro CLI (`kiro-cli`) model selection

Kiro CLI (`kiro-cli 3.14.0`) runs on its **own separate credit pool** — use it
to offload work when AGY, Codex, or OpenCode limits are tight, starting with the
lowest credit multiplier that fits the task. Check available models inside Kiro
with `/model`.

| Model             | Kiro model ID       | Credit usage | Strong points (best for)                                                              | Weak points / cautions                                                                 |
| ----------------- | ------------------- | ------------ | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Qwen3 Coder Next  | `qwen3-coder-next`  | `0.05x`      | **Cheapest** — boilerplate edits, small utility patches, test scaffolding, lint fixes | Experimental preview; keep Task Packets small and verify diffs/tests before accepting  |
| MiniMax M2.1      | `minimax-m2.1`      | `0.15x`      | Lightweight helper tasks and quick scoped formatting/drafts                           | Experimental preview; avoid large full-UI generations or strict no-tools constraints   |
| DeepSeek V3.2     | `deepseek-3.2`      | `0.25x`      | Low-cost scoped implementation, read-only diff review, edge-case checks               | Experimental preview; verify output with tests/typecheck                               |
| MiniMax M2.5      | `minimax-m2.5`      | `0.25x`      | Medium scoped coding and straightforward backend/script tasks                         | Avoid large full-UI generations or strict no-tools artifact tasks (see caution above)  |
| Claude Haiku 4.5  | `claude-haiku-4.5`  | `0.40x`      | Fast, low-cost independent checks, small refactors, and doc/schema sanity reviews     | Lighter reasoning — escalate complex multi-file reviews to Sonnet/Codex                |
| GLM-5             | `glm-5`             | `0.50x`      | Scoped single-module implementation, API/tool wiring, and focused tests               | Keep Task Packets small to avoid truncation on large generations                       |
| Auto              | `auto`              | `1.00x`      | Default Kiro routing when you don't want to pick a model manually                     | Costs more than `qwen3-coder-next` / `deepseek-3.2` / `haiku` for simple bounded tasks |
| Claude Sonnet 4.5 | `claude-sonnet-4.5` | `1.30x`      | Strong independent review & scoped implementation using Kiro's separate quota pool    | **Highest Kiro credit cost** — reserve when AGY Claude quota is low or for hard diffs  |

#### Quick task-to-model routing (save limits)

- **Simple checklist, doc, or single-file sanity check:** OpenCode `nemotron-3.5-lightning-free` → Kiro `qwen3-coder-next` (`0.05x`) / `claude-haiku-4.5` (`0.40x`) → Codex `gpt-6-luna` → AGY `gemini-helium-medium`
- **Visual / screenshot / diagram inspection:** OpenCode `nemotron-3.5-super-vl-free` → AGY `gemini-helium-medium`
- **Scoped implementation (small Task Packet):** OpenCode `glm-5.3-flash-free` → Kiro `qwen3-coder-next` (`0.05x`) / `deepseek-3.2` (`0.25x`) / `glm-5` (`0.50x`) → AGY `gemini-helium-medium` / `gemini-4-hydrogen-medium`
- **Independent diff / contract / edge-case review:** OpenCode `deepseek-v4-flash-free` → Kiro `deepseek-3.2` (`0.25x`) / `claude-haiku-4.5` (`0.40x`) / `claude-sonnet-4.5` (`1.30x`) → Codex `gpt-6.1-terra` → Codex `gpt-6.2-sol`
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
- For AI-assisted job discovery and extraction, use the compact prompt in
  [docs/RESEARCH_EXTRACTION_PROMPT.md](docs/RESEARCH_EXTRACTION_PROMPT.md) so
  results match Hodivo's schema, SEO title rules, HTTPS logo validation,
  deduplicated locations, and direct official `.pdf` paper links.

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

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
