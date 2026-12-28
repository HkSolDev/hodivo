# Model catalog

Every model the local tools listed on 2026-12-28, with thinking levels. Being
listed does not put a model on the team: see `MODEL_ROUTING.md`. No model was
test-called.

## Codex (`codex debug models`)

| ID              | Default | Levels                                           |
| --------------- | ------- | ------------------------------------------------ |
| `gpt-6.3-astra` | low     | low, medium, high, xhigh, max, ultra, persistent |
| `gpt-6.2-astra` | low     | low, medium, high, xhigh, max, ultra             |
| `gpt-6.2-sol`   | low     | low, medium, high, xhigh, max, ultra             |
| `gpt-6.1-terra` | low     | low, medium, high, xhigh, max, ultra             |
| `gpt-6.1-sol`   | low     | low, medium, high, xhigh, max, ultra             |
| `gpt-6-astra`   | low     | low, medium, high, xhigh, max, ultra             |
| `gpt-6-sol`     | medium  | low, medium, high, xhigh, max, ultra             |
| `gpt-6-luna`    | medium  | low, medium, high, xhigh, max                    |
| `gpt-5.6-luna`  | medium  | low, medium, high, xhigh, max                    |

## Antigravity (`agy models`)

The level is the end of the ID.

| Model             | IDs                                                                                                      |
| ----------------- | -------------------------------------------------------------------------------------------------------- |
| Gemini Neon       | `gemini-4-neon-high`, `gemini-4-neon-low`, `gemini-4-neon-medium`, `gemini-4-neon-xhigh`                 |
| Gemini Carbon     | `gemini-4-carbon-high`, `gemini-4-carbon-low`, `gemini-4-carbon-medium`                                  |
| Gemini Helium     | `gemini-helium-high`, `gemini-helium-low`, `gemini-helium-medium`, `gemini-helium-xhigh`                 |
| Gemini Hydrogen   | `gemini-4-hydrogen-high`, `gemini-4-hydrogen-low`, `gemini-4-hydrogen-medium`, `gemini-4-hydrogen-xhigh` |
| Orchestrator      | `gemini-pro-orchestrator-neon`, `gemini-pro-orchestrator`                                                |
| Claude Opus 5.5   | `claude-opus-5-5-high`, `claude-opus-5-5-low`, `claude-opus-5-5-medium`                                  |
| Claude Sonnet 5.5 | `claude-sonnet-5-5-high`, `claude-sonnet-5-5-low`, `claude-sonnet-5-5-medium`                            |

## OpenCode (`opencode models`)

Run as `opencode run -m <provider>/<model>#<level>`. Models are grouped by the
levels they accept. Every provider except `opencode/*-free` uses the user's own
key and may cost money. "not in catalog" means OpenCode lists the model but
publishes no levels; for `antigravity-*` the level is the end of the ID.

### opencode (9)

- **low, high, max:** `deepseek-v4.1-flash-free`
- **minimal, low, medium, high, xhigh, max:** `muse-ember-1.1-free`
- **none:** `big-pickle`, `flint-v1.1-free`, `iceman-free`, `mimo-v2.6-flash-free`, `nemotron-3.5-lightning-free`
- **none, high:** `hy4-flash-free`
- **none, minimal, low, medium, high, xhigh:** `nemotron-3.5-super-vl-free`

### cerebras (3)

- **low, medium, high:** `gpt-oss-120b`
- **none, low, medium, high:** `qwen-3.8-27b`
- **none, minimal, low, medium, high, xhigh, max:** `inkling-2-small`

### deepseek (4)

- **low, high, max:** `deepseek-flash`, `deepseek-v4-pro`
- **not in catalog:** `deepseek-chat`, `deepseek-reasoner`

### google (38)

- **budget_tokens only:** `gemini-2.5-pro`
- **budget_tokens, toggle only:** `gemini-2.5-flash`, `gemini-2.5-flash-lite`
- **low, medium, high:** `gemini-3.1-pro-preview`, `gemini-3.1-pro-preview-customtools`, `gemini-3.8-flash`, `gemini-4-carbon`, `gemini-flash-latest`, `gemini-pro-latest`
- **low, medium, high, xhigh:** `gemini-4-hydrogen`, `gemini-4-neon`
- **minimal, low, medium, high:** `gemini-3-flash-preview`, `gemini-3.1-flash-lite`, `gemini-3.5-flash-lite`, `gemini-3.6-flash`, `gemini-flash-lite-latest`
- **minimal, low, medium, high, xhigh:** `gemini-helium`
- **none:** `deep-research-max-preview-04-2026`, `deep-research-preview-04-2026`
- **not in catalog:** `antigravity-gemini-3.5-flash-lite`, `antigravity-gemini-4-hydrogen-high`, `antigravity-gemini-4-hydrogen-low`, `antigravity-gemini-4-hydrogen-medium`, `antigravity-gemini-4-hydrogen-tiered-high`, `antigravity-gemini-4-hydrogen-tiered-xhigh`, `antigravity-gemini-4-hydrogen-xhigh`, `antigravity-gemini-helium-high`, `antigravity-gemini-helium-low`, `antigravity-gemini-helium-medium`, `antigravity-gemini-helium-tiered-high`, `antigravity-gemini-helium-tiered-xhigh`, `antigravity-gemini-helium-xhigh`, `deepseek-chat`, `deepseek-reasoner`, `gemini-3-pro-preview`, `gemini-robotics-er-2-preview`
- **toggle only:** `gemma-4-26b-a4b-it`, `gemma-4-31b-it`

### groq (7)

- **low, medium, high:** `openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `openai/gpt-oss-safeguard-20b`
- **none:** `allam-2-7b`, `meta-llama/llama-prompt-guard-2-22m`, `meta-llama/llama-prompt-guard-2-86m`
- **none, default, low, medium, high:** `qwen/qwen3.8-27b`

### meta (6)

- **minimal, low, medium, high, xhigh:** `muse-spark-1.1`, `muse-spark-1.2`
- **minimal, low, medium, high, xhigh, max:** `muse-ember-1.0`, `muse-ember-1.1`, `muse-spark-1.3`, `muse-wonder-1.0`

### mistral (21)

- **low, high, max:** `mistral-5-flash`, `mistral-5-nano`, `zai-glm-5-3`, `zai-glm-5-3-flash`, `zai-glm-5-4`
- **low, medium, high:** `mistral-large-4`, `mistral-large-latest`
- **none:** `codestral-2508`, `ministral-14b-2512`, `ministral-14b-latest`, `ministral-3b-2512`, `ministral-3b-latest`, `ministral-8b-2512`, `ministral-8b-latest`, `voxtral-small-2507`, `voxtral-small-latest`
- **none, high:** `mistral-medium-latest`, `mistral-small-2603`, `mistral-small-latest`
- **none, low, high, max:** `deepseek-v4-1-flash-1017`
- **not in catalog:** `mistral-small-2506`

### openai (18)

- **low, medium, high, xhigh, max:** `gpt-6-astra`, `gpt-6.1-sol`, `gpt-6.2-astra`, `gpt-6.2-sol`, `gpt-6.3-astra`
- **none, low, medium, high, xhigh, max:** `gpt-5.6-luna`, `gpt-6-luna`, `gpt-6-sol`, `gpt-6.1-terra`
- **not in catalog:** `gpt-5.6-luna-fast`, `gpt-6-astra-fast`, `gpt-6-luna-fast`, `gpt-6-sol-fast`, `gpt-6.1-sol-fast`, `gpt-6.1-terra-fast`, `gpt-6.2-astra-fast`, `gpt-6.2-sol-fast`, `gpt-6.3-astra-fast`

### openrouter (360)

- **budget_tokens, toggle only:** `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free`, `qwen/qwen3.7-flash`, `qwen/qwen3.8-flash`, `qwen/qwen3.8-omni-flash`
- **high, xhigh, max:** `sakana/fugu-max`, `sakana/fugu-ultra`, `sakana/fugu-ultra-v2`
- **low, high, max:** `~z-ai/glm-flash-latest`, `~z-ai/glm-flash-latest:tee`, `~z-ai/glm-latest`, `~z-ai/glm-latest:tee`, `aion-labs/aion-3.5`, `aion-labs/aion-3.5-mini`, `mistralai/mistral-5-flash`, `mistralai/mistral-5-nano`, `prime-intellect/intellect-4`, `prime-intellect/intellect-4:free`, `z-ai/glm-5.3`, `z-ai/glm-5.3-flash`, `z-ai/glm-5.3-flash:tee`, `z-ai/glm-5.3-flashx`, `z-ai/glm-5.3-flashx-legal`, `z-ai/glm-5.3-prime`, `z-ai/glm-5.3:free`, `z-ai/glm-5.3:tee`, `z-ai/glm-5.4`
- **low, medium, high:** `~google/gemini-carbon-latest`, `~google/gemini-pro-latest`, `google/gemini-3.1-pro-preview`, `google/gemini-3.1-pro-preview-customtools`, `google/gemini-3.8-flash`, `google/gemini-4-argon`, `google/gemini-4-carbon`, `mistralai/mistral-large-4-0`, `openai/gpt-5.1-codex`, `openai/gpt-5.1-codex-mini`, `openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `openai/gpt-oss-safeguard-20b`, `stepfun/step-3.7-flash`, `x-ai/grok-4.5`
- **low, medium, high, xhigh:** `~google/gemini-neon-latest`, `~x-ai/grok-latest`, `google/gemini-4-hydrogen`, `google/gemini-4-neon`, `meta/muse-glimmer-1.5`, `meta/muse-glimmer-30b`, `meta/muse-spark-open`, `openai/gpt-5.1-codex-max`, `openai/gpt-5.2-codex`, `x-ai/grok-4.20-multi-agent`, `x-ai/grok-4.6`, `x-ai/grok-4.7`
- **low, medium, high, xhigh, max:** `~anthropic/claude-fable-latest`, `~anthropic/claude-opus-latest`, `~anthropic/claude-sonnet-latest`, `~openai/gpt-astra-latest`, `~openai/gpt-sol-latest`, `anthropic/claude-fable-5`, `anthropic/claude-fable-5.1`, `anthropic/claude-fable-5.2`, `anthropic/claude-opus-5.5`, `anthropic/claude-sonnet-5.5`, `minimax/minimax-m3.1-flash`, `minimax/minimax-m4`, `openai/gpt-6-astra`, `openai/gpt-6-astra-pro`, `openai/gpt-6.1-sol`, `openai/gpt-6.1-sol-pro`, `openai/gpt-6.1-terra-pro`, `openai/gpt-6.2-astra`, `openai/gpt-6.2-astra-pro`, `openai/gpt-6.2-sol`, `openai/gpt-6.2-sol-pro`, `openai/gpt-6.3-astra`, `reflection/beam-1.0-501b-a23b`, `stepfun/step-5`
- **medium, high, xhigh:** `openai/gpt-5.2-pro`, `openai/gpt-5.4-pro`, `openai/gpt-5.5-pro`
- **minimal, low, medium, high:** `google/gemini-3.5-flash`, `google/gemini-3.5-flash-lite`, `openai/gpt-5-mini`
- **minimal, low, medium, high, max:** `thinkingmachines/inkling-2-small`, `thinkingmachines/inkling-2-small:tee`
- **minimal, low, medium, high, xhigh:** `~google/gemini-flash-latest`, `~google/gemini-helium-latest`, `google/gemini-helium`, `meta/muse-spark-1.1`, `meta/muse-spark-1.2`, `qwen/qwen3.8-max-0902`, `qwen/qwen3.8-max-prime`
- **minimal, low, medium, high, xhigh, max:** `meta/muse-ember`, `meta/muse-ember-1.1`, `meta/muse-spark-1.3`, `meta/muse-wonder`
- **none:** `aion-labs/aion-2.0`, `aion-labs/aion-3.0`, `aion-labs/aion-3.0-mini`, `aion-labs/aion-rp-llama-3.1-8b`, `amazon/ergo-1.0`, `amazon/ergo-1.0:tee`, `amazon/nova-lite-v1`, `amazon/nova-micro-v1`, `amazon/nova-pro-v1`, `bytedance/ui-tars-1.5-7b`, `cognitivecomputations/dolphin-mistral-24b-venice-edition`, `cohere/command-a`, `cohere/command-r-08-2024`, `cohere/command-r-plus-08-2024`, `cohere/command-r7b-12-2024`, `deepseek/deepseek-chat`, `deepseek/deepseek-chat-v3-0324`, `deepseek/deepseek-r1-0528`, `google/gemma-2-27b-it`, `google/gemma-3-12b-it`, `google/gemma-3-27b-it`, `google/gemma-3-4b-it`, `gryphe/mythomax-l2-13b`, `inference-net/schematron-v2-small`, `inference-net/schematron-v2-turbo`, `juice/juice-1`, `liquid/lfm-2.5-24b-a2b`, `liquid/lfm-3-1.7b`, `liquid/lfm-3-1.7b:free`, `meta-llama/llama-3.1-70b-instruct`, `meta-llama/llama-3.1-8b-instruct`, `meta-llama/llama-3.2-3b-instruct`, `meta-llama/llama-3.3-70b-instruct`, `meta-llama/llama-4-maverick`, `meta-llama/llama-4-scout`, `meta-llama/llama-guard-4-12b`, `minimax/minimax-m2.5`, `minimax/minimax-m2.7`, `mistralai/ministral-14b-2512`, `mistralai/ministral-3b-2512`, `mistralai/ministral-8b-2512`, `mistralai/mistral-large-2512`, `mistralai/mistral-nemo`, `mistralai/mistral-small-24b-instruct-2501`, `mistralai/mistral-small-3.1-24b-instruct`, `mistralai/mistral-small-3.2-24b-instruct`, `mistralai/pixtral-large-2502`, `mistralai/voxtral-small-24b-2507`, `moonshotai/kimi-k2.7-code`, `morph/morph-v3-fast`, `morph/morph-v3-large`, `openai/gpt-4.1`, `openai/gpt-4.1-nano`, `openai/gpt-4o`, `openai/gpt-4o-2024-08-06`, `openai/gpt-4o-2024-11-20`, `openai/gpt-4o-mini`, `openai/gpt-4o-mini-2024-07-18`, `openai/gpt-chat-latest`, `openrouter/auto`, `openrouter/free`, `openrouter/fusion`, `openrouter/pareto-code`, `perplexity/sonar`, `perplexity/sonar-deep-research`, `perplexity/sonar-pro`, `perplexity/sonar-pro-search`, `perplexity/sonar-reasoning-pro`, `qwen/qwen-2.5-72b-instruct`, `qwen/qwen-2.5-coder-32b-instruct`, `qwen/qwen-plus`, `qwen/qwen2.5-vl-72b-instruct`, `qwen/qwen3-235b-a22b-2507`, `qwen/qwen3-30b-a3b-instruct-2507`, `qwen/qwen3-coder`, `qwen/qwen3-coder-30b-a3b-instruct`, `qwen/qwen3-coder-flash`, `qwen/qwen3-coder-next`, `qwen/qwen3-next-80b-a3b-instruct`, `qwen/qwen3-vl-235b-a22b-instruct`, `qwen/qwen3-vl-30b-a3b-instruct`, `qwen/qwen3-vl-8b-instruct`, `recursive/flint-v1.1:free`, `rekaai/reka-edge`, `rekaai/reka-flash-3`, `relace/relace-apply-3`, `relace/relace-search`, `sao10k/l3-lunaris-8b`, `scaledown/extract`, `scaledown/summarize`, `scaledown/toolcall:free`, `tencent/hy-mt2-1.8b`, `tencent/hy-mt2-30b-a3b`, `tencent/hy-mt2-7b`, `thedrummer/cydonia-24b-v4.1`, `thedrummer/skyfall-36b-v2`, `thedrummer/unslopnemo-12b`, `tngtech/deepseek-r1t2-chimera`, `writer/palmyra-x5`
- **none, high:** `mistralai/mistral-medium-3-5`, `mistralai/mistral-small-2603`, `sakana/sakana-namazu`
- **none, high, xhigh:** `deepseek/deepseek-v4-flash`, `deepseek/deepseek-v4-pro`, `z-ai/glm-5.2`
- **none, low, high:** `ibm-granite/granite-4.2-8b`, `tencent/hy4`
- **none, low, high, max:** `~deepseek/deepseek-flash-latest`, `~deepseek/deepseek-flash-latest:tee`, `~deepseek/deepseek-pro-latest`, `~deepseek/deepseek-v4-flash-latest`, `~moonshotai/kimi-latest`, `~moonshotai/kimi-pro-latest`, `baidu/ernie-light-dt-1.0-intl`, `deepseek/deepseek-v4-flash-0731`, `deepseek/deepseek-v4-flash-vision-exp`, `deepseek/deepseek-v4-pro-0813`, `deepseek/deepseek-v4.1-flash`, `deepseek/deepseek-v4.1-flash-1017`, `deepseek/deepseek-v4.1-flash-1017:tee`, `deepseek/deepseek-v4.1-flash-1214`, `deepseek/deepseek-v4.1-flash-1214:tee`, `moonshotai/kimi-k3`, `moonshotai/kimi-k3.1-pro`
- **none, low, high, xhigh:** `qwen/qwen4-35b-a3b`, `qwen/qwen4-35b-a3b:tee`, `qwen/qwen4-max`
- **none, low, medium:** `nvidia/nemotron-3-super-120b-a12b`
- **none, low, medium, high:** `baidu/ernie-5.5-flash-preview`, `openai/gpt-5.1`, `x-ai/grok-4.3`
- **none, low, medium, high, max:** `anthropic/claude-opus-4.6`, `anthropic/claude-sonnet-4.6`
- **none, low, medium, high, xhigh:** `~openai/gpt-mini-latest`, `openai/gpt-5.2`, `openai/gpt-5.3-codex`, `openai/gpt-5.4`, `openai/gpt-5.4-mini`, `openai/gpt-5.4-nano`, `openai/gpt-5.5`
- **none, low, medium, high, xhigh, max:** `~anthropic/claude-haiku-latest`, `~openai/gpt-luna-latest`, `~openai/gpt-terra-latest`, `anthropic/claude-haiku-5.5`, `anthropic/claude-opus-4.7`, `anthropic/claude-opus-4.8`, `anthropic/claude-opus-5`, `anthropic/claude-sonnet-5`, `openai/gpt-5.6-luna`, `openai/gpt-5.6-luna-pro`, `openai/gpt-5.6-sol`, `openai/gpt-5.6-sol-pro`, `openai/gpt-5.6-terra`, `openai/gpt-5.6-terra-pro`, `openai/gpt-6-luna`, `openai/gpt-6-luna-pro`, `openai/gpt-6-sol`, `openai/gpt-6-sol-pro`, `openai/gpt-6.1-terra`
- **none, low, medium, xhigh:** `qwen/qwen3.8-27b`, `qwen/qwen3.8-27b:tee`, `radixark/daisyrose-27b`
- **none, medium, high:** `nvidia/nemotron-3-ultra-550b-a55b`, `nvidia/nemotron-3-ultra-550b-a55b:free`
- **none, medium, xhigh:** `prism-ml/ternary-bonsai-2-27b`
- **none, minimal, low, medium, high:** `bytedance-seed/seed-2.0-lite`, `bytedance-seed/seed-2.0-mini`, `google/gemini-3-flash-preview`, `google/gemini-3.1-flash-lite`, `perceptron/perceptron-mk1.5`
- **none, minimal, low, medium, high, max:** `thinkingmachines/inkling`, `thinkingmachines/inkling-2-mini`, `thinkingmachines/inkling-2-mini:tee`
- **none, minimal, low, medium, high, xhigh, max:** `particle-ai/particle-1`, `upstage/solar-mini-4-5`, `upstage/solar-pro-4-contributor`, `upstage/solar-pro4`
- **not in catalog:** `~moonshotai/kimi-pro-latest:tee`, `anthropic/claude-opus-5.6`, `anthropic/claude-sonnet-5.6`, `deepseek/deepseek-v3.2:tee`, `google/gemini-2.0-flash-exp:free`, `meta/muse-glimmer-1.5:tee`, `mistralai/mistral-7b-instruct:free`, `mistralai/mistral-nemo:tee`, `moonshotai/kimi-k3.1-pro:tee`, `moonshotai/kimi-k3.2-flash`, `openai/gpt-oss-120b:tee`, `particle-ai/particle-1:free`, `qwen/qwen2.5-32b-instruct:free`, `qwen/qwen3-30b-a3b-instruct-2507:tee`, `qwen/qwen3-coder-next:tee`, `qwen/qwen3-vl-30b-a3b-instruct:tee`, `scaledown/toolcall-fast`, `subquadratic/subq-savant-1.5`, `tencent/hy4.1-flash`, `tencent/hy4.1-flash:tee`
- **toggle only:** `amazon/nova-2-lite-v1`, `anthropic/claude-haiku-4.5`, `anthropic/claude-opus-4.5`, `anthropic/claude-sonnet-4.5`, `bytedance-seed/seed-2-1-turbo`, `cohere/command-a-plus`, `deepseek/deepseek-chat-v3.1`, `deepseek/deepseek-v3.1-terminus`, `deepseek/deepseek-v3.2`, `deepseek/deepseek-v3.2-exp`, `elorian/glimpse`, `google/gemini-2.5-flash-lite`, `google/gemma-4-26b-a4b-it`, `google/gemma-4-26b-a4b-it:free`, `google/gemma-4-26b-a4b-it:tee`, `google/gemma-4-31b-it`, `google/gemma-4-31b-it:free`, `google/gemma-4-31b-it:tee`, `inclusionai/ling-3.1-flash`, `inclusionai/ling-3.2-air`, `inclusionai/ling-3.2-flash`, `kt/midm-k-3.0-pro`, `minimax/minimax-m3`, `moonshotai/kimi-k2.6`, `motif-technologies/motif-3`, `nex-agi/nex-ic`, `nvidia/nemotron-3.5-lightning`, `nvidia/nemotron-3.5-lightning:free`, `nvidia/nemotron-3.5-super-vl`, `nvidia/nemotron-3.5-super-vl:free`, `perceptron/perceptron-mk1`, `prism-ml/ternary-bonsai-2-9b`, `qwen/qwen3-14b`, `qwen/qwen3-30b-a3b`, `qwen/qwen3-32b`, `qwen/qwen3.5-122b-a10b`, `qwen/qwen3.5-27b`, `qwen/qwen3.5-27b:tee`, `qwen/qwen3.5-35b-a3b`, `qwen/qwen3.5-397b-a17b`, `qwen/qwen3.5-9b`, `qwen/qwen3.5-flash-02-23`, `qwen/qwen3.5-plus-02-15`, `qwen/qwen3.5-plus-20260420`, `qwen/qwen3.6-27b`, `qwen/qwen3.6-27b:tee`, `qwen/qwen3.6-35b-a3b`, `qwen/qwen3.6-flash`, `qwen/qwen3.6-plus`, `qwen/qwen3.7-max`, `qwen/qwen3.7-plus`, `ricursiveai/ripple-65b-preview`, `tencent/hy4-flash`, `x-ai/grok-4.20`, `xiaomi/mimo-v2.6-flash`, `xiaomi/mimo-v2.6-flash-mopd`, `xiaomi/mimo-v2.6-pro`, `xiaomi/mimo-v2.6-pro-ultraspeed`, `z-ai/glm-4.5-air`, `z-ai/glm-4.6`, `z-ai/glm-4.6v`, `z-ai/glm-4.7`, `z-ai/glm-4.7-flash`, `z-ai/glm-5`, `z-ai/glm-5.1`, `z-ai/glm-5.1:tee`, `z-ai/glm-5v-turbo`

### xai (7)

- **low, medium, high, xhigh:** `grok-4.20-multi-agent-0309`, `grok-4.5`, `grok-4.6`, `grok-4.7`
- **none:** `grok-4.20-0309-non-reasoning`, `grok-4.20-0309-reasoning`
- **none, low, medium, high, xhigh:** `grok-4.3`

### huggingface (112, from OpenCode's local catalog)

Listed by the first `opencode models` run that day but not by later ones, so
check that it appears before assigning one.

- **low, high, max:** `zai-org/GLM-5.3-Flash`, `zai-org/GLM-5.3`, `PrimeIntellect/INTELLECT-4`, `mistralai/NemoChonk-Flash-422B-A24B-Preview`, `mistralai/NemoChonk-Nano-95B-A7B-Preview`, `moonshotai/Kimi-K3.1-Pro`, `moonshotai/Kimi-K3`
- **low, medium, high:** `mistralai/Mistral-Large-4-1T-A52B`, `openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `openai/gpt-oss-safeguard-20b`
- **low, medium, high, xhigh:** `meta-models/Muse-Glimmer-1.5-30B`, `meta-models/Muse-Spark-Open-816B-A42B`, `meta-models/Muse-Glimmer-30B`
- **low, medium, high, xhigh, max:** `MiniMaxAI/MiniMax-M3.1-Flash`, `reflection/Beam-1.0-501B-A23B`, `Amazon-FMR/Ergo`
- **low, medium, xhigh:** `Qwen/Qwen3.8-2.4T-A95B`
- **minimal, low, medium, high, max:** `thinkingmachines/Inkling-2-Small`
- **none:** `NousResearch/Hermes-4-405B`, `Qwen/Qwen3-235B-A22B-Instruct-2507`, `Qwen/Qwen3-32B`, `Qwen/Qwen3.5-35B-A3B`, `Qwen/Qwen3.5-9B`, `Qwen/Qwen2.5-Coder-32B-Instruct`, `Qwen/Qwen3-VL-235B-A22B-Instruct`, `Qwen/Qwen3-Embedding-4B`, `Qwen/Qwen3-VL-30B-A3B-Instruct`, `Qwen/Qwen3-30B-A3B-Instruct-2507`, `Qwen/Qwen3-Embedding-8B`, `Qwen/Qwen3-Coder-30B-A3B-Instruct`, `Qwen/Qwen3-Coder-480B-A35B-Instruct`, `Qwen/Qwen3-30B-A3B`, `Qwen/Qwen3-Coder-Next`, `Qwen/Qwen3-VL-8B-Instruct`, `Qwen/Qwen2.5-72B-Instruct`, `Qwen/Qwen3-14B`, `Qwen/Qwen3.6-35B-A3B`, `Qwen/Qwen3-Next-80B-A3B-Instruct`, `Qwen/Qwen3.5-27B`, `Qwen/Qwen3.6-27B`, `Qwen/Qwen2.5-VL-72B-Instruct`, `MiniMaxAI/MiniMax-M3`, `MiniMaxAI/MiniMax-M2.7`, `MiniMaxAI/MiniMax-M2.5`, `zai-org/GLM-4.6`, `zai-org/GLM-4.7-Flash`, `zai-org/GLM-5`, `zai-org/GLM-4.7`, `meta-llama/Llama-3.2-3B-Instruct`, `meta-llama/Llama-3.1-70B-Instruct`, `meta-llama/Llama-3.1-8B-Instruct`, `meta-llama/Llama-Guard-4-12B`, `meta-llama/Llama-4-Scout-17B-16E-Instruct`, `meta-llama/Llama-4-Maverick-17B-128E-Instruct`, `meta-llama/Llama-3.3-70B-Instruct`, `CohereLabs/c4ai-command-r-08-2024`, `CohereLabs/c4ai-command-r-plus-08-2024`, `CohereLabs/c4ai-command-r7b-12-2024`, `CohereLabs/c4ai-command-a-03-2025`, `google/gemma-3-27b-it`, `google/gemma-3-4b-it`, `google/gemma-4-31B-it`, `google/gemma-4-26B-A4B-it`, `google/gemma-3-12b-it`, `google/gemma-2-27b-it`, `LiquidAI/LFM3-1.7B`, `LiquidAI/LFM2.5-24B-A2B`, `tngtech/DeepSeek-TNG-R1T2-Chimera`, `ByteDance-Seed/UI-TARS-1.5-7B`, `deepseek-ai/DeepSeek-R1-0528`, `deepseek-ai/DeepSeek-V3.1`, `deepseek-ai/DeepSeek-V3-0324`, `deepseek-ai/DeepSeek-V3.2`, `deepseek-ai/DeepSeek-V3`, `RekaAI/reka-edge-2603`, `microsoft/phi-4`, `Sao10K/L3-8B-Lunaris-v1`, `dphn/Dolphin-Mistral-24B-Venice-Edition`, `Gryphe/MythoMax-L2-13b`, `moonshotai/Kimi-K2.7-Code`, `moonshotai/Kimi-K2.5`, `moonshotai/Kimi-K2.6`
- **none, high:** `tencent/Hy4-flash`, `tencent/Hy4`
- **none, high, xhigh:** `zai-org/GLM-5.2`, `deepseek-ai/DeepSeek-V4-Flash`, `deepseek-ai/DeepSeek-V4-Pro`
- **none, low, high:** `ibm-granite/granite-4.2-8b`
- **none, low, high, max:** `deepseek-ai/DeepSeek-V4.1-Flash-1214`, `deepseek-ai/DeepSeek-V4.1-Flash-1017`, `deepseek-ai/DeepSeek-V4-Pro-0813`, `deepseek-ai/DeepSeek-V4-Flash-Vision-Exp`, `deepseek-ai/DeepSeek-V4.1-Flash`, `deepseek-ai/DeepSeek-V4-Flash-0731`
- **none, low, high, xhigh:** `Qwen/Qwen4-35B-A3B`
- **none, low, medium:** `nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-FP8`
- **none, low, medium, high:** `Qwen/Qwen3.5-397B-A17B`
- **none, low, medium, high, xhigh:** `XiaomiMiMo/MiMo-V2.6-Pro-RL`, `XiaomiMiMo/MiMo-V2.6-Flash-RL`, `XiaomiMiMo/MiMo-V2.6-Flash-MOPD`
- **none, low, medium, xhigh:** `RadixArk/DaisyRose-27B`, `Qwen/Qwen3.8-27B`
- **none, medium, high:** `nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-BF16`
- **none, minimal, low, medium, high, max:** `thinkingmachines/Inkling-Small`, `thinkingmachines/Inkling`, `thinkingmachines/Inkling-2-Mini`
- **toggle only:** `CohereLabs/command-a-plus-05-2026-bf16`, `nvidia/NVIDIA-Nemotron-3.5-Super-VL-120B-A12B-BF16`, `nvidia/NVIDIA-Nemotron-3.5-Lightning-30B-A3B-BF16`, `nvidia/NVIDIA-Nemotron-3-Nano-30B-A3B-BF16`, `inclusionAI/LingSante-3.1-air-VL`

## Claude Code

`claude-fable-5-2`, `claude-opus-5-6`, `claude-sonnet-5-6`, `claude-haiku-5-5`;
`--effort low` to `max`.

## Kiro (`kiro-cli chat --list-models`)

Credits per use are in brackets. Level is set with `--effort`.

- `auto` (1.00x)
- `claude-sonnet-4.5` (1.30x)
- `claude-haiku-4.5` (0.40x)
- `deepseek-3.2` (0.25x)
- `minimax-m2.5` (0.25x)
- `minimax-m2.1` (0.15x)
- `glm-5` (0.50x)
- `qwen3-coder-next` (0.05x)
