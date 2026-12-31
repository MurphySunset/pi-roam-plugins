// The Kwisatz worker facet: its four structured, read-only agent tools, built from a dependency-free copy of the
// plugin (the API files are resolved by the test runner, as a Pi install does).

import assert from "node:assert/strict";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, agentTool } from "@earendil-works/pi-roam/v1";
import { ids, testPlugin } from "@earendil-works/pi-roam/v1/testing";
import { KindTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { Connection } from "../contract.ts";

const SOURCE = fileURLToPath(new URL("../", import.meta.url));
const FILES = ["plugin.json", "package.json", "tsconfig.json", "plugin.ts", "contract.ts", "messages.ts", "worker.ts"];

test("les outils status, tables, describe et query sont structurés et en lecture seule", async () => {
	const dir = await mkdtemp(join(tmpdir(), "kwisatz-worker-"));
	try {
		for (const file of FILES) await cp(join(SOURCE, file), join(dir, file));
		const built = await testPlugin(dir, { kind: "worker", session: ids.session("s") }, context);
		try {
			const [table] = built.contributions(KindTools);
			assert.ok(table !== undefined);
			const declaration = table.value.find((entry) => entry.kind === Connection.name);
			assert.ok(declaration !== undefined);
			assert.match(declaration.description, /lecture seule/);
			assert.match(declaration.instructions ?? "", /aucun SQL libre, aucune écriture/);
			// The tool builder ignores its SessionObjects argument (it opens each connection per call).
			const tools = declaration.tools({} as never);
			assert.deepEqual(
				tools.map((tool) => tool.name).sort(),
				["describe", "query", "status", "tables"],
			);
			for (const tool of tools) {
				assert.equal(tool.direct, undefined);
				assert.match(tool.description, /lecture seule/);
				const outputSchema = JSON.parse(JSON.stringify(tool.structuredOutputSchema));
				assert.equal(typeof outputSchema, "object");
				assert.ok(JSON.stringify(outputSchema).includes("anyOf"));
				assert.ok(JSON.stringify(outputSchema).includes('"ok"'));
				assert.ok(JSON.stringify(tool.parameters).includes('"connection"'));
			}
			const query = tools.find((tool) => tool.name === "query");
			assert.ok(query !== undefined);
			const parameters = JSON.stringify(query.parameters);
			for (const field of ["table", "columns", "filters", "orderBy", "limit"]) {
				assert.ok(parameters.includes(`"${field}"`), `${field} absent des paramètres de query`);
			}
			assert.equal(agentTool(Connection.name, "query"), "mourey__kwisatz__connection__query");
		} finally {
			await built.close(context);
		}
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});
