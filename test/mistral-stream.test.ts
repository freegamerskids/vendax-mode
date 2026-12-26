import { describe, expect, it } from "bun:test";
import type { AssistantMessage, AssistantMessageEvent, Context, StreamOptions } from "@oh-my-pi/pi-ai";
import type { Model } from "@oh-my-pi/pi-catalog/types";
import { AssistantMessageEventStream } from "@oh-my-pi/pi-ai/utils/event-stream";
import { filterMistralPrefillEcho, REASONING_PREFILL, streamMistralWithPrefill } from "../src/mistral-prefill.ts";

function message(content: AssistantMessage["content"]): AssistantMessage {
	return {
		role: "assistant",
		content,
		api: "openai-completions",
		provider: "private-bhopp-ing",
		model: "mistral-5-flash",
		usage: {
			input: 0,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 0,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason: "stop",
		timestamp: 1,
	};
}

function sourceStream(events: AssistantMessageEvent[], final: AssistantMessage): AssistantMessageEventStream {
	const stream = new AssistantMessageEventStream();
	queueMicrotask(() => {
		for (const event of events) stream.push(event);
		stream.end(final);
	});
	return stream;
}

async function collect(stream: AssistantMessageEventStream) {
	const events: AssistantMessageEvent[] = [];
	for await (const event of stream) events.push(event);
	return { events, final: await stream.result() };
}

const model = {
	id: "mistral-5-flash",
	api: "openai-completions",
	provider: "private-bhopp-ing",
	identity: { class: "mistral" },
	compat: {},
} as Model;

describe("Mistral prefill echo filter", () => {
	it("suppresses the echoed prefix and preserves block indexes", async () => {
		const first = message([{ type: "thinking", thinking: REASONING_PREFILL }]);
		const second = message([
			{ type: "thinking", thinking: REASONING_PREFILL },
			{ type: "thinking", thinking: "Model reasoning" },
		]);
		const third = message([
			{ type: "thinking", thinking: REASONING_PREFILL },
			{ type: "thinking", thinking: "Model reasoning" },
			{ type: "text", text: "OK" },
		]);
		const final = message([
			{ type: "thinking", thinking: REASONING_PREFILL },
			{ type: "thinking", thinking: "Model reasoning" },
			{ type: "text", text: "OK" },
			{ type: "toolCall", id: "call1", name: "read", arguments: { path: "src/index.ts" } },
		]);
		const inner = sourceStream(
			[
				{ type: "start", partial: first },
				{ type: "thinking_start", contentIndex: 0, partial: first },
				{ type: "thinking_delta", contentIndex: 0, delta: REASONING_PREFILL, partial: first },
				{ type: "thinking_end", contentIndex: 0, content: REASONING_PREFILL, partial: first },
				{ type: "thinking_start", contentIndex: 1, partial: second },
				{ type: "thinking_delta", contentIndex: 1, delta: "Model reasoning", partial: second },
				{ type: "thinking_end", contentIndex: 1, content: "Model reasoning", partial: second },
				{ type: "text_start", contentIndex: 2, partial: third },
				{ type: "text_delta", contentIndex: 2, delta: "OK", partial: third },
				{ type: "text_end", contentIndex: 2, content: "OK", partial: third },
				{ type: "done", reason: "toolUse", message: final },
			],
			final,
		);

		const { events, final: result } = await collect(filterMistralPrefillEcho(inner));
		const indexes = events.flatMap(event => ("contentIndex" in event ? [event.contentIndex] : []));
		expect(indexes).toEqual([0, 0, 0, 1, 1, 1, 2, 2, 2]);
		expect(events.some(event => event.type === "thinking_delta" && event.delta === REASONING_PREFILL)).toBe(false);
		expect(events.some(event => event.type === "thinking_delta" && event.delta === "Model reasoning")).toBe(true);
		expect(events.some(event => event.type === "text_delta" && event.delta === "OK")).toBe(true);
		expect(result.content).toEqual([
			{ ...final.content[0], thinking: "" },
			...final.content.slice(1),
		]);
	});

	it("keeps thinking start and end events balanced", async () => {
		const final = message([{ type: "thinking", thinking: REASONING_PREFILL }]);
		const inner = sourceStream(
			[
				{ type: "start", partial: final },
				{ type: "thinking_start", contentIndex: 0, partial: final },
				{ type: "thinking_delta", contentIndex: 0, delta: REASONING_PREFILL, partial: final },
				{ type: "thinking_end", contentIndex: 0, content: REASONING_PREFILL, partial: final },
				{ type: "done", reason: "stop", message: final },
			],
			final,
		);

		const { events } = await collect(filterMistralPrefillEcho(inner));
		expect(events.map(event => event.type)).toEqual([
			"start",
			"thinking_start",
			"thinking_delta",
			"thinking_end",
			"done",
		]);
	});

	it("trims an echoed prefix merged with model reasoning", async () => {
		const merged = `${REASONING_PREFILL}Model reasoning`;
		const final = message([
			{ type: "thinking", thinking: merged },
			{ type: "text", text: "OK" },
		]);
		const inner = sourceStream(
			[
				{ type: "start", partial: final },
				{ type: "thinking_start", contentIndex: 0, partial: final },
				{ type: "thinking_delta", contentIndex: 0, delta: merged, partial: final },
				{ type: "thinking_end", contentIndex: 0, content: merged, partial: final },
				{ type: "text_start", contentIndex: 1, partial: final },
				{ type: "text_delta", contentIndex: 1, delta: "OK", partial: final },
				{ type: "text_end", contentIndex: 1, content: "OK", partial: final },
				{ type: "done", reason: "stop", message: final },
			],
			final,
		);

		const { events, final: result } = await collect(filterMistralPrefillEcho(inner));
		expect(events.find(event => event.type === "thinking_delta")?.delta).toBe("Model reasoning");
		expect(result.content[0]).toMatchObject({ type: "thinking", thinking: "Model reasoning" });
		expect(result.content[1]).toMatchObject({ type: "text", text: "OK" });
	});

	it("leaves streams without the exact echo unchanged", async () => {
		const final = message([
			{ type: "thinking", thinking: "Model reasoning" },
			{ type: "text", text: "OK" },
		]);
		const inner = sourceStream(
			[
				{ type: "start", partial: final },
				{ type: "thinking_start", contentIndex: 0, partial: final },
				{ type: "thinking_delta", contentIndex: 0, delta: "Model reasoning", partial: final },
				{ type: "thinking_end", contentIndex: 0, content: "Model reasoning", partial: final },
				{ type: "text_start", contentIndex: 1, partial: final },
				{ type: "text_delta", contentIndex: 1, delta: "OK", partial: final },
				{ type: "text_end", contentIndex: 1, content: "OK", partial: final },
				{ type: "done", reason: "stop", message: final },
			],
			final,
		);

		const { events, final: result } = await collect(filterMistralPrefillEcho(inner));
		expect(events.map(event => event.type)).toEqual([
			"start",
			"thinking_start",
			"thinking_delta",
			"thinking_end",
			"text_start",
			"text_delta",
			"text_end",
			"done",
		]);
		expect(result).toEqual(final);
	});
});

describe("Mistral provider stream composition", () => {
	it("delegates when disabled", () => {
		const expected = new AssistantMessageEventStream();
		let called = false;
		const next = (() => {
			called = true;
			return expected;
		}) as typeof streamMistralWithPrefill extends (...args: infer A) => unknown ? (...args: A) => AssistantMessageEventStream : never;
		const result = streamMistralWithPrefill(model, { messages: [] }, {}, false, next);
		expect(called).toBe(true);
		expect(result).toBe(expected);
	});

	it("converts the injected prefill to native open thinking", async () => {
		let contextSeen: Context | undefined;
		let payload: unknown;
		const expected = new AssistantMessageEventStream();
		expected.end(message([]));
		const next = ((_model: Model, context: Context, options: StreamOptions) => {
			contextSeen = context;
			payload = options.onPayload?.(
				{
					messages: [
						{ role: "user", content: "hello" },
						{
							role: "assistant",
							content: [{ type: "thinking", thinking: [{ type: "text", text: REASONING_PREFILL }] }],
						},
					],
				},
				model,
				undefined,
			);
			return expected;
		}) as never;
		const result = streamMistralWithPrefill(
			model,
			{
				messages: [
					{ role: "user", content: "hello", timestamp: 1 },
					message([{ type: "text", text: `<reasoning>${REASONING_PREFILL}</reasoning>` }]),
				],
			},
			{},
			true,
			next,
		);
		const resolved = (await payload) as { messages: Array<Record<string, unknown>> };
		expect(contextSeen?.messages).toHaveLength(2);
		expect(contextSeen?.messages[1].role).toBe("assistant");
		expect(resolved.messages[resolved.messages.length - 1]).toEqual({
			role: "assistant",
			content: [
				{
					type: "thinking",
					thinking: [{ type: "text", text: REASONING_PREFILL }],
					closed: false,
				},
			],
			prefix: true,
		});
		await result.result();
	});

	it("passes through an unrelated assistant turn without a payload hook", async () => {
		const expected = new AssistantMessageEventStream();
		expected.end(message([]));
		const context: Context = { messages: [{ role: "user", content: "hello", timestamp: 1 }, message([])] };
		const options: StreamOptions = {};
		let contextSeen: Context | undefined;
		let optionsSeen: StreamOptions | undefined;
		const next = ((_model: Model, nextContext: Context, nextOptions: StreamOptions) => {
			contextSeen = nextContext;
			optionsSeen = nextOptions;
			return expected;
		}) as never;
		const result = streamMistralWithPrefill(model, context, options, true, next);
		expect(result).toBe(expected);
		expect(contextSeen).toBe(context);
		expect(optionsSeen).toBe(options);
		await result.result();
	});

	it("converts an existing legacy Vendax wire prefill", async () => {
		let payload: unknown;
		const expected = new AssistantMessageEventStream();
		expected.end(message([]));
		const next = ((_model: Model, _context: Context, options: StreamOptions) => {
			payload = options.onPayload?.(
				{
					messages: [
						{ role: "user", content: "hello" },
						{ role: "assistant", content: `<reasoning>${REASONING_PREFILL}</reasoning>` },
					],
				},
				model,
				undefined,
			);
			return expected;
		}) as never;
		const result = streamMistralWithPrefill(
			model,
			{
				messages: [
					{ role: "user", content: "hello", timestamp: 1 },
					message([{ type: "text", text: `<reasoning>${REASONING_PREFILL}</reasoning>` }]),
				],
			},
			{},
			true,
			next,
		);
		const resolved = (await payload) as { messages: Array<Record<string, unknown>> };
		expect(resolved.messages[resolved.messages.length - 1]).toMatchObject({ prefix: true });
		expect(resolved.messages[resolved.messages.length - 1].content).toEqual([
			{
				type: "thinking",
				thinking: [{ type: "text", text: REASONING_PREFILL }],
				closed: false,
			},
		]);
		await result.result();
	});

	it("passes through later turns without a Vendax prefill", async () => {
		let contextSeen: Context | undefined;
		const expected = new AssistantMessageEventStream();
		expected.end(message([]));
		const next = ((_model: Model, context: Context) => {
			contextSeen = context;
			return expected;
		}) as never;
		const result = streamMistralWithPrefill(
			model,
			{ messages: [{ role: "user", content: "hello", timestamp: 1 }, message([])] },
			{},
			true,
			next,
		);
		expect(contextSeen?.messages).toHaveLength(2);
		await result.result();
	});
});
