# Model routing

The team list, for whoever is assigning work. Pick from here without asking the
user. Small fixes use the defaults in the root `AGENTS.md`.

Lists checked on 2026-12-28; `MODEL_CATALOG.md` has every ID, with thinking levels where the tool publishes them. No model was test-called, and the picks are starting
recommendations. Run `agy models` or `opencode models`, or open `/model` in
Codex, before an assignment. If a model is missing or rate limited, take the next
one in the same cell below.

## Pick by work and level

| Work                              | `low`                 | `medium`                  | `high`                         |
| --------------------------------- | --------------------- | ------------------------- | ------------------------------ |
| Search, logs, summaries           | Haiku 5.5, Hy4 Flash  | Haiku 5.5, Hy4 Flash      | Sonnet 5.6, Neon               |
| Boilerplate, tests, scripts       | DeepSeek Flash, Qwen3 | DeepSeek Flash, Helium    | Hydrogen                       |
| Backend, API, database            | Hydrogen              | Carbon, Hydrogen          | Carbon, GPT-6.2 Sol, Opus      |
| Other feature code                | Hydrogen              | Hydrogen, Sonnet 5.6      | GPT-6.2 Sol, Neon, Opus        |
| UI, CSS, browser checks           | Helium                | Helium, GPT-6.1 Terra     | GPT-6.1 Terra                  |
| Independent review                | GPT-6 Luna            | GPT-6.1 Terra, Sonnet 5.6 | GPT-6.2 Sol, Opus              |
| Architecture, security, hard bugs | Not suitable          | Opus                      | GPT-6.3 Astra, Fable 5.2, Opus |

- `low`: the change and the file are known, and a command can prove the result.
- `medium`: ordinary feature work and clear bugs. Start here if unsure.
- `high`: unknown cause, design decisions, security, money, concurrency, or a
  failed `medium` attempt. Go above `high` only after `high` fails.

## Fallbacks

When a model is rate limited or missing, try in this order:

1. The next model in the same table cell.
2. A similar model on another account: Codex, Claude Code, AGY, then Kiro.
3. A free OpenCode model, within the private code rule below.
4. A model on the user's own keys (Cerebras, DeepSeek, Google, Groq, Hugging
   Face, Meta, Mistral, OpenAI, OpenRouter, xAI).

The reviewer stays in a different model family from the coder.

## Thinking level

Set the level on every call; the Codex default is `low` for most models.

| Work                       | Level           | If the model lacks it |
| -------------------------- | --------------- | --------------------- |
| `low` in the table above   | `low`           | `minimal`             |
| `medium`                   | `medium`        | `high`                |
| `high`                     | `high`          | Its highest           |
| `high` already failed once | `xhigh`         | `max`                 |
| Only when the user asks    | `max` or higher | Stay at `xhigh`       |

"Higher" includes Codex's `ultra` and `persistent`.

## Models

**Codex** (subscription): `codex exec -m <id> -c model_reasoning_effort=<level>`.
Set the level every time.

- `gpt-6.3-astra`: hardest engineering, security, root cause. Use sparingly.
- `gpt-6.2-sol`: everyday coding and multi-file review.
- `gpt-6.1-terra`: scoped review, screenshots, UI debugging, computer use.
- `gpt-6-luna`: cheap, high-volume and simple checks.
- `gpt-6.2-astra`, `gpt-6.1-sol`, `gpt-6-astra`, `gpt-6-sol`, `gpt-5.6-luna`:
  older; use only if the newer one is rate limited.

**Claude Code:** `claude -p --model <id> --effort <level>`, or a subagent with
`model` and `effort`. Levels `low` to `max`.

- `claude-fable-5-2`: strongest; demanding, long-running work.
- `claude-opus-5-6`: architecture, long coding tasks, deep review.
- `claude-sonnet-5-6`: balanced coding, review and management.
- `claude-haiku-5-5`: fast and cheap search, sorting, extraction.

**Antigravity (AGY):** `agy --model <id>`.

- `gemini-4-hydrogen-<low|medium|high|xhigh>`: daily coding.
- `gemini-helium-<low|medium|high|xhigh>`: fast focused checks and browser work.
- `gemini-4-neon-<low|medium|high|xhigh>`: cross-cutting, full-stack work.
- `gemini-4-carbon-<low|medium|high>`: backend, infrastructure, pipelines.
- `claude-opus-5-5-<low|medium|high>`, `claude-sonnet-5-5-<low|medium|high>`:
  where this file says Opus or Sonnet.
- `gemini-pro-orchestrator`, `gemini-pro-orchestrator-neon`: planner plus
  executor; set each role's level in `/model`.

AGY models can be on the user's other account, which hits its limit at times.
Claude Opus 5.5 also had a `max` level on 2026-12-26.

**Kiro** (own credits): `kiro-cli chat --model <id> --effort <level>`. Cheapest
first: `qwen3-coder-next`, `minimax-m2.1`, `deepseek-3.2`, `minimax-m2.5`,
`claude-haiku-4.5`, `glm-5`, `claude-sonnet-4.5`.

**OpenCode free models:** `opencode run -m opencode/<id>#<level>`. Give them
`low`, `medium` and `high` work. The local catalog does not show every level, so
check the picker; "catalog" below is what it showed.

| ID                            | Private code | Catalog levels       | Best for                       |
| ----------------------------- | ------------ | -------------------- | ------------------------------ |
| `deepseek-v4.1-flash-free`    | Yes          | `low`, `high`, `max` | Scoped code and review         |
| `hy4-flash-free`              | Yes          | `none`, `high`       | Large context, images          |
| `mimo-v2.6-flash-free`        | Yes          | None listed          | Multimodal coding              |
| `muse-ember-1.1-free`         | No           | `minimal` to `max`   | Large context; kept 30 days    |
| `flint-v1.1-free`             | No           | None listed          | Tool-calling code              |
| `nemotron-3.5-super-vl-free`  | No           | `none` to `xhigh`    | Screenshots and layout; logged |
| `nemotron-3.5-lightning-free` | No           | None listed          | Fast simple checks; logged     |
| `big-pickle`, `iceman-free`   | No           | None listed          | Unknown models; low risk only  |

`jev-1.13-free` (a decision model) and `tidepool-alpha-free` are not in the CLI
list and have no assigned work.

## Rules

- **Private code** means anything not already public. Send it only to Claude
  Code, Codex, AGY, Kiro, or an OpenCode model marked "Yes". Never send secrets
  or `.env` files to any model.
- **Cheapest that can pass first time.** Free models and Kiro's low multipliers
  go before Astra, Fable or Opus.
- **Reviewer from a different model family** than the coder.
- **Every model in `MODEL_CATALOG.md` is on the team.** Do not remove one because
  its account hit a limit or `agy models` stopped listing it; skip it for now and
  take the next fallback.
- In OpenCode, use the free `opencode/` models. The providers on the user's own
  keys may cost money: use them only as the last fallback, and say so.
