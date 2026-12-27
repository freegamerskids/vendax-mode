import { describe, expect, it } from "bun:test";
import type { Model } from "@oh-my-pi/pi-catalog/types";
import { isMistralModel, markOutputPrefillPayload, OUTPUT_PREFILL } from "../src/mistral-prefill.ts";

function model(overrides: Record<string, unknown> = {}): Model {
	return {
		id: "mistral-5-flash",
		api: "openai-completions",
		provider: "another-gateway",
		identity: { class: "unknown" },
		compat: {},
		...overrides,
	} as Model;
}

describe("Mistral model detection", () => {
	it("detects Mistral model IDs independently of provider metadata", () => {
		expect(isMistralModel(model())).toBe(true);
		expect(isMistralModel(model({ id: "open-mixtral-8x7b" }))).toBe(true);
		expect(isMistralModel(model({ id: "mistralai/Devstral-Small-2505" }))).toBe(true);
	});

	it("detects Mistral identity and wire compatibility metadata", () => {
		expect(isMistralModel(model({ id: "custom-alias", identity: { class: "mistral" } }))).toBe(true);
		expect(isMistralModel(model({ id: "custom-alias", compat: { mistralReasoningContentParts: true } }))).toBe(true);
		expect(isMistralModel(model({ id: "custom-alias", provider: "mistral" }))).toBe(true);
	});

	it("rejects other model families and APIs", () => {
		expect(isMistralModel(model({ id: "other-model" }))).toBe(false);
		expect(isMistralModel(model({ api: "openai-responses" }))).toBe(false);
		expect(isMistralModel(undefined)).toBe(false);
	});
});

describe("output prefill payload", () => {
	it("marks only the trailing raw output text and preserves request fields", () => {
		const result = markOutputPrefillPayload({
			model: "mistral-5-flash",
			messages: [
				{ role: "user", content: "hello" },
				{ role: "assistant", content: OUTPUT_PREFILL },
			],
			stream: true,
			metadata: { preserved: true },
		});
		expect(result).toEqual({
			model: "mistral-5-flash",
			messages: [
				{ role: "user", content: "hello" },
				{ role: "assistant", content: OUTPUT_PREFILL, prefix: true },
			],
			stream: true,
			metadata: { preserved: true },
		});
	});

	it("preserves array-shaped output content and message fields", () => {
		const result = markOutputPrefillPayload({
			messages: [
				{ role: "user", content: "hello" },
				{
					role: "assistant",
					content: [{ type: "text", text: OUTPUT_PREFILL }],
					name: "preserved",
				},
			],
		});
		expect(result).toEqual({
			messages: [
				{ role: "user", content: "hello" },
				{
					role: "assistant",
					content: [{ type: "text", text: OUTPUT_PREFILL }],
					name: "preserved",
					prefix: true,
				},
			],
		});
	});

	it("does not convert reasoning content into an output prefix", () => {
		const payload = {
			messages: [
				{
					role: "assistant",
					content: [{ type: "thinking", thinking: [{ type: "text", text: OUTPUT_PREFILL }] }],
				},
			],
		};
		expect(markOutputPrefillPayload(payload)).toBe(payload);
	});

	it("passes through unrelated output turns", () => {
		const payload = { messages: [{ role: "assistant", content: "Earlier response" }] };
		expect(markOutputPrefillPayload(payload)).toBe(payload);
	});

	it("does not mark matching text when it is not the final message", () => {
		const payload = {
			messages: [
				{ role: "assistant", content: OUTPUT_PREFILL },
				{ role: "user", content: "next turn" },
			],
		};
		expect(markOutputPrefillPayload(payload)).toBe(payload);
	});

	it("does not add a second prefix to an already marked payload", () => {
		const payload = { messages: [{ role: "assistant", content: OUTPUT_PREFILL, prefix: true }] };
		expect(markOutputPrefillPayload(payload)).toBe(payload);
	});
});
