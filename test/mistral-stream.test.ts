import { describe, expect, it } from "bun:test";
import type { AssistantMessage, Context, StreamOptions } from "@oh-my-pi/pi-ai";
import type { Model } from "@oh-my-pi/pi-catalog/types";
import { AssistantMessageEventStream } from "@oh-my-pi/pi-ai/utils/event-stream";
import { OUTPUT_PREFILL, streamMistralWithPrefill } from "../src/mistral-prefill.ts";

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

function contextWith(content: AssistantMessage["content"]): Context {
	return {
		messages: [{ role: "user", content: "hello", timestamp: 1 }, message(content)],
	};
}

function endedStream(final: AssistantMessage): AssistantMessageEventStream {
	const stream = new AssistantMessageEventStream();
	stream.end(final);
	return stream;
}

const model = {
	id: "mistral-5-flash",
	api: "openai-completions",
	provider: "private-bhopp-ing",
	identity: { class: "mistral" },
	compat: {},
} as Model;

const outputContext = () => contextWith([{ type: "text", text: OUTPUT_PREFILL }]);

describe("Mistral output prefill", () => {
	it("delegates when disabled without changing context or options", () => {
		const expected = endedStream(message([{ type: "text", text: "OK" }]));
		const context = outputContext();
		const options: StreamOptions = {};
		let contextSeen: Context | undefined;
		let optionsSeen: StreamOptions | undefined;
		const next = ((_model: Model, nextContext: Context, nextOptions: StreamOptions) => {
			contextSeen = nextContext;
			optionsSeen = nextOptions;
			return expected;
		}) as never;

		const result = streamMistralWithPrefill(model, context, options, false, next);
		expect(result).toBe(expected);
		expect(contextSeen).toBe(context);
		expect(optionsSeen).toBe(options);
	});

	it("marks output text as a prefix and returns the response stream unchanged", async () => {
		const final = message([{ type: "text", text: `${OUTPUT_PREFILL}\nOK` }]);
		const expected = endedStream(final);
		let payload: unknown;
		const next = ((_model: Model, _context: Context, options: StreamOptions) => {
			payload = options.onPayload?.(
				{
					model: "mistral-5-flash",
					messages: [
						{ role: "user", content: "hello" },
						{ role: "assistant", content: OUTPUT_PREFILL },
					],
				},
				model,
				undefined,
			);
			return expected;
		}) as never;

		const result = streamMistralWithPrefill(model, outputContext(), {}, true, next);
		expect(result).toBe(expected);
		expect(await payload).toEqual({
			model: "mistral-5-flash",
			messages: [
				{ role: "user", content: "hello" },
				{ role: "assistant", content: OUTPUT_PREFILL, prefix: true },
			],
		});
		expect(await result.result()).toBe(final);
	});

	it("preserves array-shaped output content and other payload fields", async () => {
		const expected = endedStream(message([]));
		let payload: unknown;
		const next = ((_model: Model, _context: Context, options: StreamOptions) => {
			payload = options.onPayload?.(
				{
					messages: [
						{ role: "user", content: "hello" },
						{
							role: "assistant",
							content: [{ type: "text", text: OUTPUT_PREFILL }],
							name: "preserved",
						},
					],
					metadata: { preserved: true },
				},
				model,
				undefined,
			);
			return expected;
		}) as never;

		const result = streamMistralWithPrefill(model, outputContext(), {}, true, next);
		expect(await payload).toEqual({
			messages: [
				{ role: "user", content: "hello" },
				{
					role: "assistant",
					content: [{ type: "text", text: OUTPUT_PREFILL }],
					name: "preserved",
					prefix: true,
				},
			],
			metadata: { preserved: true },
		});
		expect(result).toBe(expected);
		await result.result();
	});

	it("does not convert reasoning blocks into output prefixes", () => {
		const expected = endedStream(message([]));
		let optionsSeen: StreamOptions | undefined;
		const next = ((_model: Model, _context: Context, options: StreamOptions) => {
			optionsSeen = options;
			return expected;
		}) as never;

		const result = streamMistralWithPrefill(
			model,
			contextWith([{ type: "thinking", thinking: OUTPUT_PREFILL }]),
			{},
			true,
			next,
		);
		expect(result).toBe(expected);
		expect(optionsSeen?.onPayload).toBeUndefined();
	});

	it("passes through unrelated output turns without installing a payload hook", async () => {
		const expected = endedStream(message([]));
		const context = contextWith([{ type: "text", text: "Earlier response" }]);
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

	it("does not add a second prefix to an already marked payload", async () => {
		const expected = endedStream(message([]));
		const original = {
			messages: [
				{ role: "user", content: "hello" },
				{ role: "assistant", content: OUTPUT_PREFILL, prefix: true },
			],
		};
		let payload: unknown;
		const next = ((_model: Model, _context: Context, options: StreamOptions) => {
			payload = options.onPayload?.(original, model, undefined);
			return expected;
		}) as never;

		const result = streamMistralWithPrefill(model, outputContext(), {}, true, next);
		expect(await payload).toBe(original);
		expect(result).toBe(expected);
		await result.result();
	});
});
