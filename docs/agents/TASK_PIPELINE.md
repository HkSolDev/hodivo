# Full task pipeline

For the manager only: how to run work that is not a small fix.
The root `AGENTS.md` decides which path a task takes.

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
  the free OpenCode model `opencode/deepseek-v4.1-flash-free` for scoped reviews
  when available.
- The primary assistant owns scope, assignments, review of reported evidence,
  and integration. Use the delegated results without repeating routine checks.

Check agent and model availability before assigning work. If an assignment is
blocked, reassign it to another suitable agent or approved model. The primary
assistant may run a check only when delegated options are unavailable or a
specific finding needs direct confirmation. Report that exception and why.

#### Everything else: full pipeline

Refine the task before making code changes.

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

### Parallel review and verification

Use free OpenCode models or AGY Gemini models for scoped review and verification
to conserve the primary assistant's usage. When OpenCode hits a provider-wide
limit, switch to AGY `gemini-4-hydrogen-medium` for implementation or deeper
review and `gemini-helium-medium` for focused tests, browser preview checks,
or a second review. Use OpenCode `opencode/deepseek-v4.1-flash-free` for scoped
checks when available. Use Nemotron only for public or sanitized material. Model
availability and rate limits can change.

### Running agents headless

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
non-overlapping paths under `docs/AGENT_CONTRACT_PROTOCOL.md`. Use separate ports
or isolated fixtures when concurrent checks could interfere. Recheck the final
diff if implementation changed after a review started.

Wait for each reviewer to report findings and the checks it actually ran.
Report the model, commands, and outcomes. Distinguish code review from automated
tests and browser results. Apply the mandatory delegation rule to remaining
checks.
