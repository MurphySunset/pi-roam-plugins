// The Kwisatz connection on the server (mock vault, mock HTTP): owner setup, destination + token atomicity, grants,
// read-only calls and the bounded journal.

import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, defineFacet, type PluginName, until } from "@earendil-works/pi-roam/v1";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { Connection } from "../contract.ts";
import { kwisatz } from "../plugin.ts";
import server, { JOURNAL_MAX } from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const TOKEN_A = "A".repeat(43);
const TOKEN_B = "B".repeat(43);
const CLOUD_URL = "http://127.0.0.1:17841/rpc";
const LAN_URL = "https://192.168.1.20:17842/rpc/";

function fakeVault() {
	const state = {
		secrets: new Map<string, string>(),
		puts: 0,
		gets: [] as string[],
	};
	const unused = async (): Promise<never> => {
		throw new Error("unused");
	};
	const facet = defineFacet((host) =>
		host.serve(Secrets, () => ({
			put: async ({ value }: { value: Uint8Array }) => {
				state.puts++;
				const id = `vault-${state.puts}`;
				state.secrets.set(id, new TextDecoder().decode(value));
				return id;
			},
			get: async ({ token }: { token: string }) => {
				state.gets.push(token);
				const value = state.secrets.get(token);
				if (value === undefined) throw new Error("missing secret");
				return new TextEncoder().encode(value);
			},
			replace: unused,
			remove: async ({ token }: { token: string }) => {
				state.secrets.delete(token);
				return null;
			},
			keepOnly: async ({ tokens }: { tokens?: string[] }) => {
				for (const id of [...state.secrets.keys()]) {
					if (!(tokens ?? []).includes(id)) state.secrets.delete(id);
				}
				return null;
			},
			seal: unused,
			unseal: unused,
			stageRecoveryKey: unused,
			unstageRecoveryKey: unused,
		})),
	);
	return { state, facet };
}

async function start() {
	const vault = fakeVault();
	const k = await kindServer({ name: kwisatz.name, root: ROOT, server }, Connection, context, [
		{ name: "pi.secrets", facet: vault.facet },
	]);
	const id = await k.thingIn(k.pi, "Kwisatz", {});
	const ownerRow = (await k.things.persons(context))[0]!;
	const owner = { kind: "person" as const, person: ownerRow.person, name: ownerRow.name };
	return { k, vault, id, owner };
}

const statusOk = () => Response.json({ ok: true, data: { connected: true, database: true, version: "0.1.0" } });

test("droits : Editor interroge, Admin non propriétaire ne configure pas, propriétaire configure", async (t) => {
	const { k, vault, id, owner } = await start();
	const http = t.mock.method(globalThis, "fetch", async () => statusOk());
	try {
		const editor = await k.person("Editor");
		const grants = await k.granted(editor, k.pi, id);
		for (const granted of ["status", "tables", "describe", "query", "configured", "mode", "lanIp", "history", "read", "review"])
			assert.ok(grants.includes(granted), `${granted} attendu, obtenu ${grants.join(",")}`);
		assert.ok(!grants.includes("configure"));
		await k.holding(editor, k.pi, id, async (ref, ctx) => {
			assert.equal(ref.configure, undefined);
			await assert.rejects(ref.status!({}, ctx), /non configuré/);
			assert.equal(http.mock.callCount(), 0);
			assert.deepEqual(ref.history!.value, []);
		});
		// Un Admin de l'objet qui n'est pas le propriétaire voit configure mais le serveur le refuse.
		await k.role(k.pi, id, { kind: "person", person: editor.person }, "admin");
		await k.holding(editor, k.pi, id, async (ref, ctx) => {
			await assert.rejects(ref.configure!({ mode: "cloud", token: TOKEN_A }, ctx), /propriétaire/);
			assert.equal(http.mock.callCount(), 0);
			assert.equal(vault.state.secrets.size, 0);
		});
		// Un Viewer ne reçoit ni lecture ni configuration.
		// The test's own source: `plugin()` brands plugin names only for the plugin's own declarations.
		const madeBy = { kind: "plugin" as const, plugin: kwisatz.id("test") as PluginName };
		const viewer = await k.things.createPerson({ name: "Viewer", madeBy }, context);
		await k.role(k.pi, id, { kind: "person", person: viewer }, "viewer");
		await assert.rejects(
			k.granted({ kind: "person", person: viewer, name: "Viewer" }, k.pi, id),
			/nothing given here/,
		);
		// Le propriétaire peut configurer en mode local par défaut.
		await k.holding(owner, k.pi, id, async (ref, ctx) => {
			assert.ok(ref.configure !== undefined);
			await ref.configure!({ mode: "cloud", token: TOKEN_A }, ctx);
			assert.deepEqual([...vault.state.secrets.values()], [TOKEN_A]);
			assert.equal(http.mock.callCount(), 1);
			assert.equal(ref.configured!.value, true);
			assert.equal(ref.mode!.value, "cloud");
			assert.equal(ref.lanIp!.value, "");
		});
	} finally {
		await k.close();
	}
});

test("configuration : jeton testé sur la destination, UNAUTHORIZED/réseau refusés, cible et jeton atomiques", async (t) => {
	const { k, vault, id, owner } = await start();
	let mode: "ok" | "unauthorized" | "offline" | "db" = "unauthorized";
	const calls: { url: string; auth: string | null; body: unknown; init: RequestInit }[] = [];
	const http = t.mock.method(globalThis, "fetch", async (input: unknown, init?: RequestInit) => {
		const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
		calls.push({
			url: String(input),
			auth: new Headers(init?.headers).get("Authorization"),
			body,
			init: init ?? {},
		});
		if (body.op === "query")
			return Response.json({
				ok: true,
				data: { columns: ["CODE"], rows: [["ABC"]], truncated: false },
			});
		if (mode === "unauthorized") return Response.json({ ok: false, error: "UNAUTHORIZED" });
		if (mode === "offline") throw new TypeError("fetch failed");
		if (mode === "db") return Response.json({ ok: false, error: "DB_ERROR" });
		return statusOk();
	});
	try {
		await k.holding(owner, k.pi, id, async (ref, ctx) => {
			await assert.rejects(ref.configure!({ mode: "cloud", token: "trop-court" }, ctx), /invalide/);
			await assert.rejects(ref.configure!({ mode: "cloud", token: TOKEN_A }, ctx), /UNAUTHORIZED/);
			assert.equal(vault.state.puts, 0);
			assert.equal(vault.state.secrets.size, 0);
			assert.equal(ref.configured!.value, false);
			assert.equal(calls.at(-1)!.url, CLOUD_URL);
			assert.equal(calls.at(-1)!.auth, `Bearer ${TOKEN_A}`);
			assert.deepEqual(calls.at(-1)!.body, { op: "status" });

			// Mode LAN : adresses non privées/canoniques, ou IP en mode local, refusées avant tout appel.
			const before = calls.length;
			for (const invalid of ["192.168.01.20", "8.8.8.8", "172.15.0.1", "172.32.0.1", "127.0.0.1", "169.254.1.1", "", "192.168.1.20/24", "example.com"])
				await assert.rejects(ref.configure!({ mode: "lan", lanIp: invalid, token: TOKEN_B }, ctx), /IP LAN invalide/);
			await assert.rejects(ref.configure!({ mode: "lan", token: TOKEN_B }, ctx), /IP LAN invalide/);
			await assert.rejects(ref.configure!({ mode: "cloud", lanIp: "192.168.1.20", token: TOKEN_B }, ctx), /inattendue/);
			assert.equal(calls.length, before);

			mode = "ok";
			await ref.configure!({ mode: "cloud", token: TOKEN_A }, ctx);
			assert.deepEqual([...vault.state.secrets.entries()], [["vault-1", TOKEN_A]]);
			assert.equal(ref.configured!.value, true);
			assert.equal(ref.mode!.value, "cloud");
			assert.equal(ref.lanIp!.value, "");

			// Un mauvais jeton LAN ne remplace ni la cible ni le jeton existants.
			mode = "unauthorized";
			await assert.rejects(
				ref.configure!({ mode: "lan", lanIp: "192.168.1.20", token: TOKEN_B }, ctx),
				/UNAUTHORIZED/,
			);
			assert.equal(calls.at(-1)!.url, LAN_URL);
			assert.equal(calls.at(-1)!.auth, `Bearer ${TOKEN_B}`);
			assert.deepEqual([...vault.state.secrets.entries()], [["vault-1", TOKEN_A]]);
			assert.equal(ref.mode!.value, "cloud");
			assert.equal(ref.lanIp!.value, "");

			mode = "offline";
			await assert.rejects(
				ref.configure!({ mode: "lan", lanIp: "192.168.1.20", token: TOKEN_B }, ctx),
				/OFFLINE/,
			);
			assert.deepEqual([...vault.state.secrets.entries()], [["vault-1", TOKEN_A]]);
			mode = "db";
			await assert.rejects(
				ref.configure!({ mode: "lan", lanIp: "192.168.1.20", token: TOKEN_B }, ctx),
				/DB_ERROR/,
			);
			assert.deepEqual([...vault.state.secrets.entries()], [["vault-1", TOKEN_A]]);

			// Jeton LAN valide : nouveau secret, cible et référence changées ensemble, ancien secret retiré.
			mode = "ok";
			await ref.configure!({ mode: "lan", lanIp: "192.168.1.20", token: TOKEN_B }, ctx);
			assert.deepEqual([...vault.state.secrets.entries()], [["vault-2", TOKEN_B]]);
			assert.equal(vault.state.puts, 2);
			assert.equal(ref.configured!.value, true);
			assert.equal(ref.mode!.value, "lan");
			assert.equal(ref.lanIp!.value, "192.168.1.20");
			assert.equal(calls.at(-1)!.url, LAN_URL);
			assert.equal(calls.at(-1)!.auth, `Bearer ${TOKEN_B}`);

			// La lecture suivante utilise bien la paire LAN + vault-2, sans redirection ni option TLS exotique.
			const answer = await ref.query!({ table: "Client", columns: ["CODE"] }, ctx);
			assert.deepEqual(answer, { ok: true, data: { columns: ["CODE"], rows: [["ABC"]], truncated: false } });
			assert.equal(calls.at(-1)!.url, LAN_URL);
			assert.equal(calls.at(-1)!.auth, `Bearer ${TOKEN_B}`);
			assert.equal(calls.at(-1)!.init.redirect, "error");
			assert.equal(vault.state.gets.at(-1), "vault-2");
			assert.deepEqual(Object.keys(calls.at(-1)!.init).sort(), ["body", "headers", "method", "redirect", "signal"]);

			// Retour au mode local avec son jeton propre : troisième secret, jamais de réutilisation.
			await ref.configure!({ mode: "cloud", token: TOKEN_A }, ctx);
			assert.deepEqual([...vault.state.secrets.entries()], [["vault-3", TOKEN_A]]);
			assert.equal(vault.state.puts, 3);
			assert.equal(ref.mode!.value, "cloud");
			assert.equal(ref.lanIp!.value, "");
			await ref.query!({ table: "Client", columns: ["CODE"] }, ctx);
			assert.equal(calls.at(-1)!.url, CLOUD_URL);
			assert.equal(calls.at(-1)!.auth, `Bearer ${TOKEN_A}`);
			assert.equal(vault.state.gets.at(-1), "vault-3");

			await until(ref.history!, (history) => history.length >= 6, within("journal", context));
			const journal = ref.history!.value.join("\n");
			for (const forbidden of [TOKEN_A, TOKEN_B, "192.168.1.20", "Client", "ABC", "trop-court"])
				assert.ok(!journal.includes(forbidden), `le journal ne doit pas contenir ${forbidden}`);
			for (const line of ref.history!.value)
				assert.match(line, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z · (configure|query) · (OK|UNAUTHORIZED|OFFLINE|DB_ERROR)$/);
		});
	} finally {
		await k.close();
	}
});

test("lecture : status, tables, describe et query, journal sans paramètres ni données", async (t) => {
	const { k, vault, id, owner } = await start();
	const calls: { url: string; init: RequestInit; body: unknown }[] = [];
	t.mock.method(globalThis, "fetch", async (input: unknown, init?: RequestInit) => {
		const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
		calls.push({ url: String(input), init: init ?? {}, body });
		if (body.op === "status") return statusOk();
		if (body.op === "tables") return Response.json({ ok: true, data: { tables: ["Client", "FAV_ENTETE"] } });
		if (body.op === "describe")
			return Response.json({ ok: true, data: { table: "Client", columns: ["CODE", "NOM"] } });
		return Response.json({
			ok: true,
			data: {
				columns: ["CODE", "NOM", "ACTIF", "SOLDE"],
				rows: [["ABC", "Nom Privé", true, null]],
				truncated: false,
			},
		});
	});
	try {
		await k.holding(owner, k.pi, id, async (ref, ctx) => {
			await ref.configure!({ mode: "cloud", token: TOKEN_A }, ctx);
		});
		const editor = await k.person("Equipe");
		await k.holding(editor, k.pi, id, async (ref, ctx) => {
			assert.deepEqual(await ref.status!({}, ctx), {
				ok: true,
				data: { connected: true, database: true, version: "0.1.0" },
			});
			assert.deepEqual(await ref.tables!({}, ctx), { ok: true, data: { tables: ["Client", "FAV_ENTETE"] } });
			assert.deepEqual(await ref.describe!({ table: "Client" }, ctx), {
				ok: true,
				data: { table: "Client", columns: ["CODE", "NOM"] },
			});
			assert.deepEqual(
				await ref.query!(
					{
						table: "Client",
						columns: ["CODE", "NOM", "ACTIF", "SOLDE"],
						filters: [{ column: "NOM", op: "like", value: "Nom%" }],
						orderBy: [{ column: "CODE", direction: "asc" }],
						limit: 10,
					},
					ctx,
				),
				{
					ok: true,
					data: {
						columns: ["CODE", "NOM", "ACTIF", "SOLDE"],
						rows: [["ABC", "Nom Privé", true, null]],
						truncated: false,
					},
				},
			);
			for (const call of calls) {
				assert.equal(call.url, CLOUD_URL);
				assert.equal(call.init.method, "POST");
				assert.equal(call.init.redirect, "error");
				assert.equal(new Headers(call.init.headers).get("Authorization"), `Bearer ${TOKEN_A}`);
			}
			assert.deepEqual(calls.at(-1)!.body, {
				op: "query",
				table: "Client",
				columns: ["CODE", "NOM", "ACTIF", "SOLDE"],
				filters: [{ column: "NOM", op: "like", value: "Nom%" }],
				orderBy: [{ column: "CODE", direction: "asc" }],
				limit: 10,
			});
			await until(ref.history!, (history) => history.length === 5, within("journal", context));
			const text = ref.history!.value.join("\n");
			for (const forbidden of [TOKEN_A, "Client", "FAV_ENTETE", "ABC", "Nom Privé", "Nom%", "EMAIL"])
				assert.ok(!text.includes(forbidden), `le journal ne doit pas contenir ${forbidden}`);
			for (const line of ref.history!.value)
				assert.match(line, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z · (configure|status|tables|describe|query) · OK$/);
		});
	} finally {
		await k.close();
	}
});

test("erreurs du pont : codes seuls, journal sans résultat ni paramètre, borné à 200 lignes", async (t) => {
	const { k, id, owner } = await start();
	let answer: () => Response = statusOk;
	t.mock.method(globalThis, "fetch", async () => answer());
	try {
		await k.holding(owner, k.pi, id, async (ref, ctx) => {
			await ref.configure!({ mode: "cloud", token: TOKEN_A }, ctx);
			answer = () => Response.json({ ok: false, error: "OFFLINE" });
			assert.deepEqual(await ref.status!({}, ctx), { ok: false, error: "OFFLINE" });
			answer = () => new Response("private upstream body", { status: 500 });
			assert.deepEqual(await ref.tables!({}, ctx), { ok: false, error: "INTERNAL" });
			answer = () => Response.json({ ok: false, error: "DB_ERROR", detail: "private" });
			assert.deepEqual(await ref.describe!({ table: "Client" }, ctx), { ok: false, error: "INTERNAL" });
			answer = () => Response.json({ ok: false, error: "DB_ERROR" });
			assert.deepEqual(
				await ref.query!({ table: "Client", columns: ["CODE"], filters: [{ column: "CODE", op: "=", value: "ABC" }] }, ctx),
				{ ok: false, error: "DB_ERROR" },
			);
			await assert.rejects(ref.describe!({ table: "Client;DROP" }, ctx));
			await until(ref.history!, (history) => history.length === 5, within("journal", context));
			const text = ref.history!.value.join("\n");
			for (const forbidden of ["private", "ABC", "Client", "detail"]) assert.ok(!text.includes(forbidden));
			assert.ok(text.includes("status · OFFLINE"));
			assert.ok(text.includes("tables · INTERNAL"));
			assert.ok(text.includes("describe · INTERNAL"));
			assert.ok(text.includes("query · DB_ERROR"));

			answer = statusOk;
			for (let index = 0; index < JOURNAL_MAX + 5; index++) await ref.status!({}, ctx);
			await until(ref.history!, (history) => history.length === JOURNAL_MAX, within("journal", context));
			assert.equal(ref.history!.value.length, JOURNAL_MAX);
			assert.ok(ref.history!.value.every((line) => line.includes("status · OK")));
		});
	} finally {
		await k.close();
	}
});

test("une seule requête à la fois : la seconde répond BUSY sans toucher au pont", async (t) => {
	const { k, id, owner } = await start();
	let release: ((response: Response) => void) | undefined;
	let started: (() => void) | undefined;
	const begun = new Promise<void>((resolve) => {
		started = resolve;
	});
	let calls = 0;
	t.mock.method(globalThis, "fetch", async () => {
		calls++;
		if (calls === 2) {
			started?.();
			return new Promise<Response>((resolve) => {
				release = resolve;
			});
		}
		return statusOk();
	});
	try {
		await k.holding(owner, k.pi, id, async (ref, ctx) => {
			await ref.configure!({ mode: "cloud", token: TOKEN_A }, ctx); // call 1
			const first = ref.status!({}, ctx); // call 2 (pending)
			await begun;
			const second = await ref.tables!({}, ctx);
			assert.deepEqual(second, { ok: false, error: "BUSY" });
			assert.equal(calls, 2);
			release?.(statusOk());
			assert.deepEqual(await first, { ok: true, data: { connected: true, database: true, version: "0.1.0" } });
			await until(ref.history!, (history) => history.length === 3, within("journal", context));
			const journal = ref.history!.value;
			assert.ok(journal.some((line) => line.includes("tables · BUSY")));
			assert.ok(journal.some((line) => line.includes("status · OK")));
			assert.ok(journal.some((line) => line.includes("configure · OK")));
		});
	} finally {
		await k.close();
	}
});
