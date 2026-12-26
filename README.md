# Vendax Mode

An [omp](https://github.com/can1357/oh-my-pi) plugin that, while enabled, adds a hardcoded analysis preamble to the model context:

1. **System prompt** — appends a `# Vendax Mode` policy block to the session system prompt.
2. **Reasoning prefill** — on the opening request only, appends a transient assistant message whose only content is a `thinking` block, or a `<reasoning>...</reasoning>` text block when Mistral tag mode is enabled. The model continues from that reasoning.

The prefill is injected on the first provider request of a conversation through the `context` event and is **not persisted** into the session transcript. Once the conversation contains an assistant turn, later prompts and tool-call continuations do not re-inject it. The system prompt is appended through `before_agent_start` and survives tool-call continuations.

## Install

From this directory:

```sh
omp plugin link .
```

Or install a published package with `omp plugin install vendax-mode`.

The plugin is enabled as soon as it loads.

## Usage

| Command | Effect |
| --- | --- |
| `/vendax` | Toggle on/off |
| `/vendax on` | Enable |
| `/vendax off` | Disable |
| `/vendax status` | Report current state |
| `/vendax mistral on` | Wrap the prefill in `<reasoning>...</reasoning>` |
| `/vendax mistral off` | Use the default `thinking` block |
| `/vendax mistral status` | Report Mistral tag mode |

Start with Vendax Mode disabled:

```sh
VENDAX_MODE=0 omp
```

Start with the Mistral reasoning tag enabled:

```sh
VENDAX_MISTRAL=1 omp
```

Mistral tag mode can also be toggled at runtime with `/vendax mistral on` and `/vendax mistral off`. It is off by default and applies to the opening prefill only.

Only the main agent is affected. Subagents run without the appended policy or prefill.

## Customize

Edit the two constants in [`src/index.ts`](src/index.ts):

- `REASONING_PREFILL` — text placed in the assistant `thinking` block, or inside `<reasoning>...</reasoning>` when Mistral tag mode is enabled.
- `SYSTEM_PROMPT` — block appended to the system prompt.

## Provider behavior

A reasoning prefill depends on the provider accepting a trailing assistant turn or replaying assistant thinking.

- By default, Mistral and DeepSeek-style providers with typed reasoning content (for example `mistral-reasoning-content-parts`) receive the prefill as a thinking part.
- With Mistral tag mode enabled, the prefill is sent as assistant text `<reasoning>...</reasoning>` instead. Use it for endpoints that expect the tag rather than a typed thinking part.
- For Mistral chat-completions models, a `before_provider_request` hook adds `prefix: true` to the final wire message when it is this plugin's prefill. Mistral requires this flag for a trailing assistant turn; other messages and providers are unchanged.
- Anthropic rejects assistant-prefill endings, may drop unsigned thinking, and appends a continuation pad. The prefill may degrade to a text prefix or be omitted there.
- Providers that do not replay assistant reasoning still receive the trailing assistant message but may discard the thinking text.

## Development

The extension has no runtime dependencies; imports from `@oh-my-pi/pi-ai` and `@oh-my-pi/pi-coding-agent` are type-only and erased at load.

For editor/typecheck support, install the host packages:

```sh
bun add -d @oh-my-pi/pi-ai @oh-my-pi/pi-coding-agent typescript @types/node
```

## License

MIT
