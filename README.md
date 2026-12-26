# Vendax Mode

An [omp](https://github.com/can1357/oh-my-pi) plugin that, while enabled, adds a hardcoded analysis preamble to the model context:

1. **System prompt** — appends a `# Vendax Mode` policy block to the session system prompt.
2. **Reasoning prefill** — on the opening request only, appends a transient assistant message whose only content is a `thinking` block. `/vendax mistral on` enables the native Mistral continuation; `/vendax mistral off` skips the Mistral prefill. Other providers retain their existing thinking/tag behavior.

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
| `/vendax mistral on` | Enable Mistral prefill and native stream handling |
| `/vendax mistral off` | Disable Mistral prefill and stream handling |
| `/vendax mistral status` | Report Mistral mode |

Start with Vendax Mode disabled:

```sh
VENDAX_MODE=0 omp
```

Start with Mistral mode enabled:

```sh
VENDAX_MISTRAL=1 omp
```

Use `/vendax mistral on` and `/vendax mistral off` to toggle Mistral mode at runtime. It is off by default. The native stream integration applies to `private-bhopp-ing`; non-Mistral providers keep their existing thinking/tag formatting.

Only the main agent is affected. Subagents run without the appended policy or prefill.

## Customize

Edit the two constants in [`src/index.ts`](src/index.ts):

- `REASONING_PREFILL` — text placed in the assistant `thinking` block or supported text wrapper.
- `SYSTEM_PROMPT` — block appended to the system prompt.

## Provider behavior

A reasoning prefill depends on the provider accepting a trailing assistant turn or replaying assistant thinking.

- **Mistral chat-completions models restore the prefill as a native open `ThinkChunk` (`closed: false`) with `prefix: true`.** This satisfies the trailing-assistant rule and continues in the reasoning channel. A scoped provider stream wrapper suppresses only the exact echoed prefill characters, preserving subsequent model reasoning, visible answers, tool calls, and content-block indexes. Streams without that exact echo pass through unchanged; later turns do not receive another prefill.
- DeepSeek-style providers with typed reasoning content receive the prefill as a thinking part.
- Mistral mode supplies a legacy `<reasoning>...</reasoning>` context block for conversion; the outgoing Mistral payload always uses native open thinking instead. Non-Mistral providers retain their existing thinking/tag choice.
- Anthropic rejects assistant-prefill endings, may drop unsigned thinking, and appends a continuation pad. The prefill may degrade to a text prefix or be omitted there.
- Providers that do not replay assistant reasoning still receive the trailing assistant message but may discard the thinking text.

## Development

The Mistral stream integration uses `@oh-my-pi/pi-ai` and `@oh-my-pi/pi-catalog` at runtime. Other extension imports are type-only and erased at load.

Install the development-only typecheck packages and run the checks:

```sh
bun install
bun run test
bun run typecheck
```

## License

MIT
