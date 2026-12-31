// The HTTP client alone, without Pi: fixed URL, bearer header, validation, errors, timeout, single flight, size bound.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	type FetchLike,
	GATEWAY_LAN_PORT,
	GATEWAY_TIMEOUT_MS,
	GATEWAY_URL,
	MAX_RESPONSE_BYTES,
	createGatewayClient,
	isPrivateIPv4,
	lanGatewayUrl,
} from "../client.ts";

const TOKEN = "A".repeat(43);

function json(body: unknown, init?: ResponseInit): Response {
	return new Response(JSON.stringify(body), {
		status: 200,
		headers: { "Content-Type": "application/json" },
		...init,
	});
}

type Call = { url: string; init: RequestInit; body: unknown };

function gateway(answer: (body: Record<string, unknown>) => Response | Promise<Response>): {
	fetch: FetchLike;
	calls: Call[];
} {
	const calls: Call[] = [];
	const fetch: FetchLike = async (url, init) => {
		const body = JSON.parse(String(init.body)) as Record<string, unknown>;
		calls.push({ url, init, body });
		return answer(body);
	};
	return { fetch, calls };
}

describe("client HTTP Kwisatz", () => {
	it("envoie status sur l’URL fixe, sans redirection, avec le jeton en Bearer", async () => {
		const { fetch, calls } = gateway(() =>
			json({ ok: true, data: { connected: true, database: true, version: "0.1.0" } }),
		);
		const client = createGatewayClient({ fetch });
		const answer = await client.status(TOKEN);
		assert.deepEqual(answer, { ok: true, data: { connected: true, database: true, version: "0.1.0" } });
		assert.equal(calls.length, 1);
		assert.equal(calls[0]!.url, GATEWAY_URL);
		assert.equal(calls[0]!.url, "http://127.0.0.1:17841/rpc");
		assert.equal(calls[0]!.init.method, "POST");
		assert.equal(calls[0]!.init.redirect, "error");
		assert.equal(new Headers(calls[0]!.init.headers).get("Authorization"), `Bearer ${TOKEN}`);
		assert.equal(new Headers(calls[0]!.init.headers).get("Content-Type"), "application/json");
		assert.deepEqual(calls[0]!.body, { op: "status" });
		assert.ok(calls[0]!.init.signal instanceof AbortSignal);
	});

	it("transmet tables, describe et query normalisés (défaut limit 50)", async () => {
		const { fetch, calls } = gateway((body) => {
			if (body.op === "tables") return json({ ok: true, data: { tables: ["Client", "FAV_ENTETE"] } });
			if (body.op === "describe") return json({ ok: true, data: { table: "Client", columns: ["CODE", "NOM"] } });
			return json({
				ok: true,
				data: {
					columns: ["CODE", "NOM", "ACTIF", "SOLDE"],
					rows: [["ABC", "Test", true, null], ["DEF", "Exemple", false, 12.5]],
					truncated: false,
				},
			});
		});
		const client = createGatewayClient({ fetch });
		assert.deepEqual(await client.tables(TOKEN), { ok: true, data: { tables: ["Client", "FAV_ENTETE"] } });
		assert.deepEqual(await client.describe(TOKEN, "Client"), {
			ok: true,
			data: { table: "Client", columns: ["CODE", "NOM"] },
		});
		const answer = await client.query(TOKEN, {
			table: "Client",
			columns: ["CODE", "NOM", "ACTIF", "SOLDE"],
		});
		assert.equal(answer.ok, true);
		assert.deepEqual(calls.map((call) => call.body), [
			{ op: "tables" },
			{ op: "describe", table: "Client" },
			{ op: "query", table: "Client", columns: ["CODE", "NOM", "ACTIF", "SOLDE"], limit: 50 },
		]);
	});

	it("transmet filtres, tri et limite valides", async () => {
		const { fetch, calls } = gateway(() =>
			json({ ok: true, data: { columns: ["CODE", "NOM"], rows: [["ABC", "Test"]], truncated: true } }),
		);
		const client = createGatewayClient({ fetch });
		const answer = await client.query(TOKEN, {
			table: "Client",
			columns: ["CODE", "NOM"],
			filters: [
				{ column: "CODE", op: "=", value: "ABC" },
				{ column: "NOM", op: "like", value: "Tes%" },
				{ column: "SOLDE", op: ">=", value: 10.5 },
				{ column: "ACTIF", op: "!=", value: true },
			],
			orderBy: [
				{ column: "CODE", direction: "asc" },
				{ column: "NOM", direction: "desc" },
			],
			limit: 200,
		});
		assert.deepEqual(answer, {
			ok: true,
			data: { columns: ["CODE", "NOM"], rows: [["ABC", "Test"]], truncated: true },
		});
		assert.deepEqual(calls[0]!.body, {
			op: "query",
			table: "Client",
			columns: ["CODE", "NOM"],
			filters: [
				{ column: "CODE", op: "=", value: "ABC" },
				{ column: "NOM", op: "like", value: "Tes%" },
				{ column: "SOLDE", op: ">=", value: 10.5 },
				{ column: "ACTIF", op: "!=", value: true },
			],
			orderBy: [
				{ column: "CODE", direction: "asc" },
				{ column: "NOM", direction: "desc" },
			],
			limit: 200,
		});
	});

	it("refuse en INVALID toute requête hors limites sans appeler le réseau", async () => {
		const { fetch, calls } = gateway(() => json({ ok: true, data: {} }));
		const client = createGatewayClient({ fetch });
		const invalid: unknown[] = [
			null,
			[],
			{},
			{ table: "Client;DROP", columns: ["CODE"] },
			{ table: "1Client", columns: ["CODE"] },
			{ table: "Client", columns: [] },
			{ table: "Client", columns: Array.from({ length: 25 }, () => "CODE") },
			{ table: "Client", columns: ["CODE"], extra: true },
			{ table: "Client", columns: ["CODE"], limit: 0 },
			{ table: "Client", columns: ["CODE"], limit: 201 },
			{ table: "Client", columns: ["CODE"], limit: 1.5 },
			{ table: "Client", columns: ["CODE"], limit: "50" },
			{ table: "Client", columns: ["CODE"], filters: [{ column: "CODE", op: "LIKE", value: "A" }] },
			{ table: "Client", columns: ["CODE"], filters: [{ column: "CODE", op: "=", value: "x".repeat(257) }] },
			{ table: "Client", columns: ["CODE"], filters: [{ column: "CODE", op: "=", value: Number.NaN }] },
			{ table: "Client", columns: ["CODE"], filters: [{ column: "CODE", op: "=", value: null }] },
			{ table: "Client", columns: ["CODE"], filters: [{ column: "CODE", op: "=", value: "A", extra: 1 }] },
			{ table: "Client", columns: ["CODE"], filters: Array.from({ length: 9 }, () => ({ column: "CODE", op: "=", value: "A" })) },
			{ table: "Client", columns: ["CODE"], orderBy: [{ column: "CODE", direction: "up" }] },
			{ table: "Client", columns: ["CODE"], orderBy: Array.from({ length: 3 }, () => ({ column: "CODE", direction: "asc" })) },
		];
		for (const input of invalid) {
			assert.deepEqual(await client.query(TOKEN, input), { ok: false, error: "INVALID" });
		}
		assert.deepEqual(await client.describe(TOKEN, "Client;DROP"), { ok: false, error: "INVALID" });
		assert.equal(calls.length, 0);
	});

	it("ne relaie que les codes d’erreur autorisés, jamais le texte distant", async () => {
		let reply: Response = json({ ok: false, error: "UNAUTHORIZED" });
		const { fetch, calls } = gateway(() => reply);
		const client = createGatewayClient({ fetch });
		for (const code of ["OFFLINE", "BUSY", "TIMEOUT", "INVALID", "FORBIDDEN", "DB_ERROR", "TOO_LARGE", "UNAUTHORIZED", "INTERNAL"]) {
			reply = json({ ok: false, error: code });
			assert.deepEqual(await client.status(TOKEN), { ok: false, error: code });
		}
		reply = json({ ok: false, error: "SOMETHING_ELSE", detail: "secret" });
		assert.deepEqual(await client.status(TOKEN), { ok: false, error: "INTERNAL" });
		reply = new Response("private database text", { status: 500 });
		assert.deepEqual(await client.status(TOKEN), { ok: false, error: "INTERNAL" });
		reply = new Response("nope", { status: 401 });
		assert.deepEqual(await client.status(TOKEN), { ok: false, error: "UNAUTHORIZED" });
		reply = new Response("nope", { status: 403 });
		assert.deepEqual(await client.status(TOKEN), { ok: false, error: "FORBIDDEN" });
		reply = new Response("nope", { status: 504 });
		assert.deepEqual(await client.status(TOKEN), { ok: false, error: "TIMEOUT" });
		reply = new Response("nope", { status: 413 });
		assert.deepEqual(await client.status(TOKEN), { ok: false, error: "TOO_LARGE" });
		reply = new Response("nope", { status: 429 });
		assert.deepEqual(await client.status(TOKEN), { ok: false, error: "BUSY" });
		reply = new Response("nope", { status: 400 });
		assert.deepEqual(await client.status(TOKEN), { ok: false, error: "INVALID" });
		assert.equal(calls.length, 17);
	});

	it("vérifie la forme des réponses et ne garde que les champs connus", async () => {
		let reply = json({ ok: true, data: { connected: true, database: true, version: "0.1.0", extra: "x" } });
		const { fetch } = gateway(() => reply);
		const client = createGatewayClient({ fetch });
		assert.deepEqual(await client.status(TOKEN), { ok: false, error: "INTERNAL" });
		reply = json({ ok: true, data: { connected: true, database: "yes", version: "0.1.0" } });
		assert.deepEqual(await client.status(TOKEN), { ok: false, error: "INTERNAL" });
		reply = json({ ok: true, data: { tables: ["Client;DROP"] } });
		assert.deepEqual(await client.tables(TOKEN), { ok: false, error: "INTERNAL" });
		reply = json({ ok: true, data: { table: "Autre", columns: ["CODE"] } });
		assert.deepEqual(await client.describe(TOKEN, "Client"), { ok: false, error: "INTERNAL" });
		reply = json({ ok: true, data: { columns: ["AUTRE"], rows: [], truncated: false } });
		assert.deepEqual(await client.query(TOKEN, { table: "Client", columns: ["CODE"] }), {
			ok: false,
			error: "INTERNAL",
		});
		reply = json({ ok: true, data: { columns: ["CODE"], rows: [["A", "B"]], truncated: false } });
		assert.deepEqual(await client.query(TOKEN, { table: "Client", columns: ["CODE"] }), {
			ok: false,
			error: "INTERNAL",
		});
		reply = json({ ok: true, data: { columns: ["CODE"], rows: [{ a: 1 }], truncated: false } });
		assert.deepEqual(await client.query(TOKEN, { table: "Client", columns: ["CODE"] }), {
			ok: false,
			error: "INTERNAL",
		});
		reply = json({ ok: true, data: { columns: ["CODE"], rows: [], truncated: false } });
		assert.deepEqual(await client.query(TOKEN, { table: "Client", columns: ["CODE"] }), {
			ok: true,
			data: { columns: ["CODE"], rows: [], truncated: false },
		});
	});

	it("classe réseau en OFFLINE, délai en TIMEOUT, sans réessayer", async () => {
		let calls = 0;
		const offline = createGatewayClient({
			fetch: async () => {
				calls++;
				throw new TypeError("fetch failed: secret host detail");
			},
		});
		assert.deepEqual(await offline.status(TOKEN), { ok: false, error: "OFFLINE" });
		assert.equal(calls, 1);

		calls = 0;
		const timeout = createGatewayClient({
			timeoutMs: 10,
			fetch: async (_url, init) => {
				calls++;
				return new Promise<Response>((_resolve, reject) => {
					init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
				});
			},
		});
		assert.deepEqual(await timeout.status(TOKEN), { ok: false, error: "TIMEOUT" });
		assert.equal(calls, 1);

		calls = 0;
		const explicit = createGatewayClient({
			fetch: async () => {
				calls++;
				throw new DOMException("timeout", "TimeoutError");
			},
		});
		assert.deepEqual(await explicit.status(TOKEN), { ok: false, error: "TIMEOUT" });
		assert.equal(calls, 1);
		assert.equal(GATEWAY_TIMEOUT_MS, 15_000);
	});

	it("n’a qu’une requête en vol : la seconde répond BUSY, puis la suivante passe", async () => {
		let release: ((response: Response) => void) | undefined;
		let calls = 0;
		const client = createGatewayClient({
			fetch: async () => {
				calls++;
				return new Promise<Response>((resolve) => {
					release = resolve;
				});
			},
		});
		const first = client.status(TOKEN);
		await Promise.resolve();
		assert.deepEqual(await client.tables(TOKEN), { ok: false, error: "BUSY" });
		assert.equal(calls, 1);
		release?.(json({ ok: true, data: { connected: true, database: true, version: "0.1.0" } }));
		assert.deepEqual(await first, { ok: true, data: { connected: true, database: true, version: "0.1.0" } });
		assert.equal(calls, 1);
		release = (response) => void response;
		const next = client.tables(TOKEN);
		await Promise.resolve();
		release?.(json({ ok: true, data: { tables: ["Client"] } }));
		assert.deepEqual(await next, { ok: true, data: { tables: ["Client"] } });
		assert.equal(calls, 2);
	});

	it("libère le verrou après une erreur et borne la taille de la réponse", async () => {
		let calls = 0;
		const failing = createGatewayClient({
			fetch: async () => {
				calls++;
				return new Response("private", { status: 500 });
			},
		});
		assert.deepEqual(await failing.status(TOKEN), { ok: false, error: "INTERNAL" });
		assert.deepEqual(await failing.status(TOKEN), { ok: false, error: "INTERNAL" });
		assert.equal(calls, 2);

		const huge = "x".repeat(MAX_RESPONSE_BYTES + 1024);
		const big = createGatewayClient({
			fetch: async () => json({ ok: true, data: { connected: true, database: true, version: huge } }),
		});
		assert.deepEqual(await big.status(TOKEN), { ok: false, error: "TOO_LARGE" });
	});
});

describe("client HTTP Kwisatz en mode LAN", () => {
	it("dérive l’URL LAN exacte, en HTTPS avec slash final, sans option TLS ni redirection", async () => {
		const calls: Call[] = [];
		const fetch: FetchLike = async (url, init) => {
			calls.push({ url, init, body: JSON.parse(String(init.body)) });
			return json({ ok: true, data: { connected: true, database: true, version: "0.1.0" } });
		};
		const client = createGatewayClient({ lanIp: "192.168.1.20", fetch });
		assert.deepEqual(await client.status("L".repeat(43)), {
			ok: true,
			data: { connected: true, database: true, version: "0.1.0" },
		});
		assert.equal(calls.length, 1);
		assert.equal(calls[0]!.url, "https://192.168.1.20:17842/rpc/");
		assert.equal(calls[0]!.url, lanGatewayUrl("192.168.1.20"));
		assert.equal(calls[0]!.init.method, "POST");
		assert.equal(calls[0]!.init.redirect, "error");
		assert.equal(new Headers(calls[0]!.init.headers).get("Authorization"), `Bearer ${"L".repeat(43)}`);
		assert.deepEqual(calls[0]!.body, { op: "status" });
		assert.deepEqual(Object.keys(calls[0]!.init).sort(), ["body", "headers", "method", "redirect", "signal"]);
		assert.equal(GATEWAY_LAN_PORT, 17842);
	});

	it("n’accepte que les IPv4 privées RFC1918 canoniques et explicites", () => {
		for (const ip of ["10.0.0.1", "10.255.255.254", "172.16.0.1", "172.31.255.254", "192.168.0.1", "192.168.255.254"]) {
			assert.equal(isPrivateIPv4(ip), true, ip);
			assert.equal(lanGatewayUrl(ip), `https://${ip}:17842/rpc/`);
		}
		for (const value of [
			"8.8.8.8",
			"172.15.255.255",
			"172.32.0.1",
			"192.169.0.1",
			"127.0.0.1",
			"169.254.1.1",
			"0.0.0.0",
			"255.255.255.255",
			"224.0.0.1",
			"10.0.0.01",
			"192.168.01.20",
			"192.168.1",
			"192.168.1.1.1",
			"192.168.1.256",
			"192.168.1.1/24",
			"192.168.1.1:17842",
			" 192.168.1.2",
			"192.168.1.2 ",
			"example.com",
			"fe80::1",
			"",
			null,
			42,
		]) {
			assert.equal(isPrivateIPv4(value), false, String(value));
			assert.throws(() => lanGatewayUrl(value as string), RangeError);
			assert.throws(() => createGatewayClient({ lanIp: value as string }), RangeError);
		}
		assert.equal(isPrivateIPv4(undefined), false);
	});
});
