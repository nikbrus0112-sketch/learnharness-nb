/** CLI thinking signatures reach the narration guard. Synthetic CLI lines only; no provider calls. */
import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";

import type { AssistantMessage, AssistantMessageEvent } from "@earendil-works/pi-ai";
import { normalizeContext } from "@earendil-works/pi-ai/utils/transcript";

import { parseCliLine } from "../src/agent/claude-code/cli-events.ts";
import { CLAUDE_CODE_MODELS } from "../src/agent/claude-code/provider.ts";
import { createClaudeCodeStreamFunction, type RunClaude } from "../src/agent/claude-code/stream.ts";
import { isNarrationBlock, makeNarrationGuard, NARRATION_BLOCK_REASON } from "../src/agent/narration-guard.ts";

const FAKE_CLAUDE = fileURLToPath(new URL("./fixtures/claude-code/fake-claude.mjs", import.meta.url));

// Same synthetic header layout as tests/narration-guard.test.ts: it exercises the
// guard's heuristic, not a documented provider format.
const sig = (type: string) => Buffer.from(`\x08\x04\x12\x10\n\x11\x08\x13\x18\x028\x01B\t${type}\x12\x0cpayload`).toString("base64");

function streamEvent(event: object): string {
	return JSON.stringify({ type: "stream_event", event });
}

async function runFakeScenario(t: TestContext, scenario: string[]): Promise<AssistantMessageEvent[]> {
	const dir = mkdtempSync(join(tmpdir(), "claude-code-thinking-signature-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const scenarioFile = join(dir, "scenario.jsonl");
	writeFileSync(scenarioFile, `${scenario.join("\n")}\n`);

	const runClaude: RunClaude = (args, options) => {
		const child = spawn(process.execPath, [FAKE_CLAUDE, ...args], {
			cwd: options.cwd,
			env: { ...options.env, FAKE_CLAUDE_SCENARIO: scenarioFile },
			stdio: ["pipe", "pipe", "pipe", "ipc"],
		}) as ChildProcessWithoutNullStreams;
		t.after(() => child.kill("SIGKILL"));
		return child;
	};

	const model = CLAUDE_CODE_MODELS[0];
	assert.ok(model);
	const context = normalizeContext({
		systemPrompt: "You are a tutor.",
		messages: [{ role: "user", content: "hi", timestamp: 0 }],
		tools: [],
	});
	const events: AssistantMessageEvent[] = [];
	for await (const event of createClaudeCodeStreamFunction(runClaude)(model, context, { sessionId: "thinking-signature-test" })) {
		events.push(event);
	}
	return events;
}

/** A thinking block whose signature arrives as a signature_delta, then an empty text block. */
function signedThinkingScenario(signature: string): string[] {
	return [
		streamEvent({ type: "message_start", message: { usage: { input_tokens: 3, output_tokens: 1 } } }),
		streamEvent({ type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "", signature: "" } }),
		streamEvent({ type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "Summarized feedback." } }),
		streamEvent({ type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: signature.slice(0, 8) } }),
		streamEvent({ type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: signature.slice(8) } }),
		streamEvent({ type: "content_block_stop", index: 0 }),
		streamEvent({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 9 } }),
		streamEvent({ type: "message_stop" }),
	];
}

async function finalMessage(t: TestContext, scenario: string[]): Promise<AssistantMessage> {
	const done = (await runFakeScenario(t, scenario)).at(-1);
	assert.ok(done?.type === "done");
	return done.message;
}

test("parseCliLine reads signature_delta and a content_block_start signature", () => {
	assert.deepEqual(
		parseCliLine(streamEvent({ type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "abc=" } })),
		{ type: "signatureDelta", index: 0, signature: "abc=" },
	);
	assert.equal(
		parseCliLine(streamEvent({ type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "" } })),
		null,
	);
	assert.equal(parseCliLine(streamEvent({ type: "content_block_delta", index: 0, delta: { type: "signature_delta" } })), null);
	assert.deepEqual(
		parseCliLine(streamEvent({ type: "content_block_start", index: 1, content_block: { type: "thinking", thinking: "", signature: "xyz=" } })),
		{ type: "blockStart", index: 1, block: { type: "thinking", signature: "xyz=" } },
	);
	assert.deepEqual(
		parseCliLine(streamEvent({ type: "content_block_start", index: 1, content_block: { type: "thinking", thinking: "", signature: "" } })),
		{ type: "blockStart", index: 1, block: { type: "thinking" } },
	);
});

test("the CLI stream keeps a thinking block's streamed signature", async (t) => {
	const signature = sig("thinking");
	const message = await finalMessage(t, signedThinkingScenario(signature));
	assert.deepEqual(message.content, [{ type: "thinking", thinking: "Summarized feedback.", thinkingSignature: signature }]);
});

test("the CLI stream keeps a signature given at content_block_start", async (t) => {
	const signature = sig("thinking");
	const message = await finalMessage(t, [
		streamEvent({ type: "message_start", message: { usage: { input_tokens: 3, output_tokens: 1 } } }),
		streamEvent({ type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "Whole thought", signature } }),
		streamEvent({ type: "content_block_stop", index: 0 }),
		streamEvent({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 9 } }),
		streamEvent({ type: "message_stop" }),
	]);
	assert.deepEqual(message.content, [{ type: "thinking", thinking: "Whole thought", thinkingSignature: signature }]);
});

test("the narration guard blocks a question after CLI-streamed narration, not after plain thinking", async (t) => {
	const quiz = { type: "toolCall", id: "q1", name: "quiz", arguments: {} } as const;
	const ask = (message: AssistantMessage) => {
		const assistantMessage = { ...message, content: [...message.content, quiz] } as AssistantMessage;
		return makeNarrationGuard().beforeToolCall!({ assistantMessage, toolCall: quiz } as never);
	};

	const narration = await finalMessage(t, signedThinkingScenario(sig("narration")));
	assert.equal(isNarrationBlock(narration.content[0] as never), true);
	const blocked = await ask(narration);
	assert.equal(blocked?.block, true);
	assert.equal(blocked?.reason, NARRATION_BLOCK_REASON);

	const thinking = await finalMessage(t, signedThinkingScenario(sig("thinking")));
	assert.equal(isNarrationBlock(thinking.content[0] as never), false);
	assert.equal(await ask(thinking), undefined);
});
