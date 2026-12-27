# Vendax Mode

An [omp](https://github.com/can1357/oh-my-pi) plugin that, while enabled, adds a hardcoded output preamble to the model context:

1. **System prompt** — appends a `# Vendax Mode` policy block to the session system prompt.
2. **Output prefill** — on the opening request only, appends a transient assistant message containing the raw prefill as ordinary output `text`, not a `thinking` block or reasoning-tag wrapper. `/vendax mistral on` enables the Mistral output prefill with `prefix: true`; `/vendax mistral off` skips it because Mistral rejects an unprefixed trailing assistant message.

The prefill is injected on the first provider request of a conversation through the `context` event and is **not persisted** into the session transcript. Once the conversation contains an assistant turn, later prompts and tool-call continuations do not re-inject it. The system prompt is appended through `before_agent_start` and survives tool-call continuations.

Response streams are not filtered. Providers may echo the output prefill into visible answer text before the model’s continuation.

## Install

From this directory:

```sh
omp plugin link .
```

Or install a published package with `omp plugin install vendax-mode`.

The plugin is enabled as soon as it loads. Restart omp after updating it; running sessions keep their loaded extension code. For a linked installation, pull the linked checkout before restarting. For a packaged installation, install the updated package before restarting.

## Usage

| Command | Effect |
| --- | --- |
| `/vendax` | Toggle on/off |
| `/vendax on` | Enable |
| `/vendax off` | Disable |
| `/vendax status` | Report current state |
| `/vendax mistral on` | Enable the raw Mistral output prefill with `prefix: true` |
| `/vendax mistral off` | Skip the Mistral output prefill |
| `/vendax mistral status` | Report Mistral mode |

Start with Vendax Mode disabled:

```sh
VENDAX_MODE=0 omp
```

Start with Mistral output-prefix handling enabled:

```sh
VENDAX_MISTRAL=1 omp
```

Use `/vendax mistral on` and `/vendax mistral off` to toggle the Mistral output prefill at runtime. It is off by default. Other providers retain the raw output prefill. `/vendax off` disables the entire plugin, including the prefill.

Only the main agent is affected. Subagents run without the appended policy or prefill.

## Customize

Edit the prefill in [`src/mistral-prefill.ts`](src/mistral-prefill.ts) and the system prompt in [`src/index.ts`](src/index.ts):

- `OUTPUT_PREFILL` — raw text placed in the assistant output `text` block.
- `SYSTEM_PROMPT` — block appended to the system prompt.

## Provider behavior

An output prefill depends on the provider accepting a trailing assistant text turn.

- **With Mistral mode on, Mistral chat-completions requests mark only the injected assistant output text with `prefix: true`.** The content remains ordinary output text, with no `thinking` part, `closed` flag, or reasoning-tag wrapper. The authorized endpoint accepts this shape and may echo the prefix into visible answer content before the model continuation. Response streams pass through unchanged.
- With Mistral mode off, no Mistral prefill is injected; this prevents the HTTP 400 `invalid_request_message_order` (`param=3230`) caused by an unprefixed trailing assistant message.
- Other providers receive the same unwrapped assistant output text; provider-specific trailing-assistant rules still apply.
- Later turns and subagents do not receive another prefill.

## Development

The extension has no runtime package imports. `@oh-my-pi/pi-ai`, `@oh-my-pi/pi-catalog`, and `@oh-my-pi/pi-coding-agent` are development-only type dependencies.

Install the development packages and run the checks:

```sh
bun install
bun run test
bun run typecheck
```

## License

MIT
