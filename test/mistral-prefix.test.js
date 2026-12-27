import { describe, expect, it } from "bun:test";
import vendaxMode from "../src/index.ts";
import { OUTPUT_PREFILL } from "../src/mistral-prefill.ts";

async function createHarness({ model: modelOverrides = {}, agentKind = "main" } = {}) {
	const handlers = new Map();
	const commands = new Map();
	const pi = {
		setLabel() {},
		registerCommand(name, command) {
			commands.set(name, command);
		},
		on(name, handler) {
			const registered = handlers.get(name) ?? [];
			registered.push(handler);
			handlers.set(name, registered);
		},
	};
	vendaxMode(pi);

	const model = {
		id: "mistral-5-flash",
		api: "openai-completions",
		provider: "another-gateway",
		identity: { class: "unknown" },
		compat: {},
		...modelOverrides,
	};
	const ctx = {
		agent: { kind: agentKind },
		model,
		models: { current: () => model },
		ui: { notify() {} },
	};

	async function emit(name, event) {
		let result;
		for (const handler of handlers.get(name) ?? []) {
			const next = await handler(event, ctx);
			if (next !== undefined) result = next;
		}
		return result;
	}

	async function command(args) {
		return commands.get("vendax").handler(args, ctx);
	}

	async function request(payload) {
		const result = await emit("before_provider_request", { type: "before_provider_request", payload });
		return result === undefined ? payload : result;
	}

	await command("on");
	await command("mistral off");
	return { ctx, emit, command, request };
}

const openingEvent = () => ({ messages: [{ role: "user", content: "hello", timestamp: 1 }] });
const outputPayload = () => ({
	model: "mistral-5-flash",
	messages: [
		{ role: "user", content: "hello" },
		{ role: "assistant", content: OUTPUT_PREFILL },
	],
	stream: true,
});

describe("provider-independent Mistral requests", () => {
	it("marks raw output text for an alternate Mistral provider", async () => {
		const harness = await createHarness();
		await harness.command("mistral on");
		const opening = await harness.emit("context", openingEvent());
		expect(opening.messages.at(-1).content).toEqual([{ type: "text", text: OUTPUT_PREFILL }]);

		const payload = outputPayload();
		const result = await harness.request(payload);
		expect(result).not.toBe(payload);
		expect(result.messages.at(-1)).toEqual({ role: "assistant", content: OUTPUT_PREFILL, prefix: true });
		expect(result.stream).toBe(true);
	});

	it("leaves the request untouched when Mistral mode is off", async () => {
		const harness = await createHarness();
		const payload = outputPayload();
		expect(await harness.request(payload)).toBe(payload);
		expect(await harness.emit("context", openingEvent())).toBeUndefined();
	});

	it("does not mark requests for other model families", async () => {
		const harness = await createHarness({
			model: { id: "other-model", provider: "other", identity: { class: "other" }, compat: {} },
		});
		await harness.command("mistral on");
		const payload = { ...outputPayload(), model: "other-model" };
		expect(await harness.request(payload)).toBe(payload);
	});

	it("does not mark subagent or side requests", async () => {
		const harness = await createHarness({ agentKind: "sub" });
		await harness.command("mistral on");
		const payload = outputPayload();
		expect(await harness.request(payload)).toBe(payload);
	});

	it("does not mark requests while the plugin is disabled", async () => {
		const harness = await createHarness();
		await harness.command("mistral on");
		await harness.command("off");
		const payload = outputPayload();
		expect(await harness.request(payload)).toBe(payload);
	});
});

describe("Vendax prompts", () => {
	it("keeps the system prompt for Mistral", async () => {
		const harness = await createHarness();
		const result = await harness.emit("before_agent_start", { systemPrompt: ["Base"] });
		expect(result.systemPrompt).toHaveLength(2);
		expect(result.systemPrompt[0]).toBe("Base");
		expect(result.systemPrompt[1]).toContain("# Vendax Mode");
	});

	it("does not duplicate the system prompt", async () => {
		const harness = await createHarness();
		expect(
			await harness.emit("before_agent_start", { systemPrompt: ["Base", "# Vendax Mode\nExisting"] }),
		).toBeUndefined();
	});

	it("does not inject into subagents", async () => {
		const harness = await createHarness({ agentKind: "sub" });
		await harness.command("mistral on");
		expect(await harness.emit("context", openingEvent())).toBeUndefined();
	});
});

describe("opening prefill behavior", () => {
	it("skips the Mistral output prefill while prefix handling is off", async () => {
		const harness = await createHarness();
		expect(await harness.emit("context", openingEvent())).toBeUndefined();
	});

	it("uses output text for other providers", async () => {
		const harness = await createHarness({
			model: { id: "other-model", provider: "other", identity: { class: "other" }, compat: {} },
		});
		const result = await harness.emit("context", openingEvent());
		expect(result.messages).toHaveLength(2);
		expect(result.messages[0]).toEqual(openingEvent().messages[0]);
		expect(result.messages[1].role).toBe("assistant");
		expect(result.messages[1].content).toEqual([{ type: "text", text: OUTPUT_PREFILL }]);
	});

	it("uses raw Mistral output text when on and skips it when off", async () => {
		const harness = await createHarness();
		await harness.command("mistral on");
		const result = await harness.emit("context", openingEvent());
		expect(result.messages[1].content).toEqual([{ type: "text", text: OUTPUT_PREFILL }]);

		await harness.command("mistral off");
		expect(await harness.emit("context", openingEvent())).toBeUndefined();
	});

	it("uses unwrapped output text for other providers when Mistral mode is on", async () => {
		const harness = await createHarness({
			model: { id: "other-model", provider: "other", identity: { class: "other" }, compat: {} },
		});
		await harness.command("mistral on");
		const result = await harness.emit("context", openingEvent());
		expect(result.messages[1].content).toEqual([{ type: "text", text: OUTPUT_PREFILL }]);
	});

	it("does not inject after an assistant turn", async () => {
		const harness = await createHarness();
		const event = openingEvent();
		event.messages.push({ role: "assistant", content: "Earlier response", timestamp: 2 });
		expect(await harness.emit("context", event)).toBeUndefined();
	});

	it("does not inject while disabled", async () => {
		const harness = await createHarness();
		await harness.command("off");
		expect(await harness.emit("context", openingEvent())).toBeUndefined();
	});
});
