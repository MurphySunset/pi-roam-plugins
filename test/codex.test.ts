import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, Workspace } from "@earendil-works/pi-roam/v1";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import {
	builtInPlugin,
	ids,
	owner,
	TEST_MODEL_PROVIDER,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText } from "@earendil-works/pi-roam/v1/worker";
import { AutoNameWorker, SettingsBoard } from "../contract.ts";

it("names a session through the configured openai-codex provider", async (test) => {
	const root = fileURLToPath(new URL("../", import.meta.url));
	const dataDir = await mkdtemp(join(tmpdir(), "auto-codex-"));
	const model = ids.model("gpt-5.6-luna");
	const claims = { "https://api.openai.com/auth": { chatgpt_account_id: "test-account" } };
	const apiKey = `test.${btoa(JSON.stringify(claims))}.fixture`;
	const requests: string[] = [];
	const endpoint = createServer((req, res) => {
		if (req.method !== "POST") {
			res.writeHead(400).end();
			return;
		}
		requests.push(`${req.url} ${req.headers["chatgpt-account-id"]}`);
		req.resume();
		const item = {
			type: "message",
			id: "msg_1",
			role: "assistant",
			content: [{ type: "output_text", text: "Titre Codex", annotations: [] }],
		};
		const events = [
			{ type: "response.output_item.added", item: { ...item, content: [] } },
			{ type: "response.output_item.done", item },
			{ type: "response.completed", response: { id: "resp_1", status: "completed", output: [item] } },
		];
		res
			.writeHead(200, { "Content-Type": "text/event-stream" })
			.end(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""));
	});
	await new Promise<void>((resolve) => endpoint.listen(0, "127.0.0.1", resolve));
	test.after(async () => {
		endpoint.close();
		await rm(dataDir, { recursive: true, force: true });
	});
	const address = endpoint.address();
	assert.ok(address && typeof address !== "string");
	const baseUrl = `http://127.0.0.1:${address.port}`;
	await writeFile(join(dataDir, "models.json"), JSON.stringify({ providers: { "openai-codex": { baseUrl, apiKey } } }));
	const t = await testServer({ dataDir, plugins: [TEST_MODEL_PROVIDER, root] }, context);
	try {
		const user = await owner(t, context);
		const h = await testHarness(t, { plugins: [TEST_MODEL_PROVIDER, root, builtInPlugin("providers")] }, context);
		try {
			const client = await t.client(user, context);
			const models = await client.get(SessionModels, { workspace: h.session, agents: "own" }, context);
			// Pi-level models.json first, then the harness provider in the session (nearest last).
			const [provider] = models.providers.value;
			models.release();
			assert.ok(provider);
			const board = await client.get(SettingsBoard, {}, context);
			await board.update({ model: { provider, model, thinking: "off" } }, context);
			board.release();
			h.respond([fauxAssistantMessage([fauxText("Done.")])]);
			await h.ask("Réparer la connexion.", context);
			const workspace = await client.get(Workspace, { workspace: h.session }, context);
			const deadline = Date.now() + 5000;
			while (workspace.info.value.name !== "Titre Codex" && Date.now() < deadline) {
				await new Promise((resolve) => setTimeout(resolve, 25));
			}
			assert.equal(workspace.info.value.name, "Titre Codex");
			workspace.release();
			const answer = await h.host.root(
				async (ctx) => {
					const worker = await ctx.get(AutoNameWorker, { session: h.session });
					try {
						return await worker.regenerate!({}, ctx);
					} finally {
						worker.release();
					}
				},
				context,
				{ principal: { kind: "server" } },
			);
			assert.equal(answer.name, "Titre Codex");
			assert.deepEqual(requests, Array(2).fill("/codex/responses test-account"));
		} finally {
			await h.close(context);
		}
	} finally {
		await t.close(context);
	}
});
