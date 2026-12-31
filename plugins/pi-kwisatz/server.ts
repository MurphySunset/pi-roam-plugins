// The Kwisatz connection on the server: destination + vault token reference kept atomically, the bounded journal, and
// the read-only gateway calls (default local relay, or explicit LAN relay over HTTPS).

import {
	arr,
	callerKeyOf,
	type Ctx,
	defineFacet,
	forbidden,
	obj,
	type PiRoamPrincipal,
	str,
} from "@earendil-works/pi-roam/v1";
import { OwnerAccess, thingServer } from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { type Answer, type GatewayClient, createGatewayClient, isPrivateIPv4 } from "./client.ts";
import { Connection, Mode } from "./contract.ts";
import { kwisatz } from "./plugin.ts";

/** The journal keeps the last 200 operation names and outcomes; never destinations, tables, parameters or values. */
export const JOURNAL_MAX = 200;

/** A bridge token: base64url, at least 32 random bytes (43 characters), at most 512. */
const TOKEN = /^[A-Za-z0-9_-]{43,512}$/;

/** One connection's destination and vault token reference, changed together in one value update. */
type StoredConfig = { readonly mode: "cloud" | "lan"; readonly lanIp: string; readonly token: string };

const Config = kwisatz.thingValue<typeof Connection, StoredConfig>(Connection, "config", {
	version: 1,
	schema: obj({ mode: Mode, lanIp: str(), token: str() }),
	empty: { mode: "cloud", lanIp: "", token: "" },
});

/** One connection's bounded journal. */
const Ledger = kwisatz.thingValue(Connection, "ledger", {
	version: 1,
	schema: obj({ history: arr(str()) }),
	empty: { history: [] },
});

/** One journal line: UTC time, operation and outcome code; no personal data, destination, parameter or result. */
export function journalLine(op: string, outcome: string): string {
	return `${new Date().toISOString()} · ${op} · ${outcome}`;
}

type Target = { readonly mode: "cloud" | "lan"; readonly lanIp: string };

export default defineFacet((host, self) => {
	// One gateway request at a time across every connection and both destinations; configure runs one at a time.
	let inFlight = false;
	let configuring = false;

	function clientFor(target: Target): GatewayClient {
		return target.mode === "lan" ? createGatewayClient({ lanIp: target.lanIp }) : createGatewayClient();
	}

	/** One request at a time: another call answers BUSY without touching the bridge. */
	async function solo<T>(send: () => Promise<Answer<T>>): Promise<Answer<T>> {
		if (inFlight) return { ok: false, error: "BUSY" };
		inFlight = true;
		try {
			return await send();
		} finally {
			inFlight = false;
		}
	}

	thingServer(host, Connection, {
		values: [Config, Ledger],
		implement: ({ self, thing, caller }) => {
			const config = Config.at(self, thing);
			const ledger = Ledger.at(self, thing);
			const record = (op: string, outcome: string, ctx: Ctx<PiRoamPrincipal>) =>
				ledger.update((current) => ({
					history: [journalLine(op, outcome), ...current.history].slice(0, JOURNAL_MAX),
				}), ctx);
			const call = async <T>(
				op: string,
				use: (client: GatewayClient, secret: string) => Promise<Answer<T>>,
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<Answer<T>> => {
				// One snapshot: the destination and the token reference used together are always the same generation.
				const current = config.value.value;
				if (!current.token)
					throw forbidden("Kwisatz non configuré. Le propriétaire doit enregistrer le jeton dans la vue Kwisatz.");
				const client = clientFor(current);
				let answer: Answer<T>;
				try {
					const vault = await ctx.get(Secrets, {});
					answer = await solo(() =>
						withSecret(
							vault,
							{ thing, token: current.token },
							(bytes) => use(client, new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
							ctx,
						),
					);
				} catch {
					throw forbidden("Jeton Kwisatz indisponible. Le propriétaire doit l’enregistrer à nouveau.");
				}
				await record(op, answer.ok ? "OK" : answer.error, ctx);
				return answer;
			};
			return {
				configured: () => self.derive([config.value], ([current]) => current.token !== ""),
				mode: () => self.derive([config.value], ([current]) => current.mode),
				lanIp: () => self.derive([config.value], ([current]) => current.lanIp),
				history: () => self.derive([ledger.value], ([current]) => current.history),
				status: (_args, ctx) => call("status", (client, secret) => client.status(secret), ctx),
				tables: (_args, ctx) => call("tables", (client, secret) => client.tables(secret), ctx),
				describe: ({ table }, ctx) => call("describe", (client, secret) => client.describe(secret, table), ctx),
				query: (input, ctx) => call("query", (client, secret) => client.query(secret, input), ctx),
				configure: async ({ mode, lanIp: rawLanIp, token: rawToken }, ctx) => {
					if (caller.kind !== "person" || !(await ctx.get(OwnerAccess, { callerKey: callerKeyOf(caller) })).owner.value)
						throw forbidden("Configuration réservée au propriétaire.");
					const value = rawToken.trim();
					if (!TOKEN.test(value)) throw forbidden("Jeton API invalide (base64url, 43 caractères minimum).");
					let target: Target;
					if (mode === "lan") {
						const ip = (rawLanIp ?? "").trim();
						if (!isPrivateIPv4(ip)) throw forbidden("Adresse IP LAN invalide (IPv4 privée RFC1918 canonique requise).");
						target = { mode: "lan", lanIp: ip };
					} else {
						if ((rawLanIp ?? "").trim() !== "") throw forbidden("Adresse IP LAN inattendue en mode local.");
						target = { mode: "cloud", lanIp: "" };
					}
					if (configuring) throw forbidden("Configuration déjà en cours. Réessayer.");
					configuring = true;
					try {
						// The candidate token must prove itself on the selected destination before anything changes.
						const checked = await solo(() => clientFor(target).status(value));
						if (!checked.ok) {
							await record("configure", checked.error, ctx);
							throw forbidden(
								checked.error === "UNAUTHORIZED"
									? "Jeton refusé par le pont (UNAUTHORIZED). Aucune configuration remplacée."
									: `Vérification impossible (${checked.error}). Pont local ou LAN injoignable ou occupé ; aucune configuration remplacée.`,
							);
						}
						const bytes = new TextEncoder().encode(value);
						try {
							const vault = await ctx.get(Secrets, {});
							// A fresh vault secret for this destination and token: an old one is never reused.
							const id = await vault.put({ thing, value: bytes }, ctx);
							try {
								// Destination and new token reference change together in one atomic value update.
								await config.update(() => ({ mode: target.mode, lanIp: target.lanIp, token: id }), ctx);
							} catch {
								await vault.remove({ thing, token: id }, ctx).catch(() => {});
								throw new Error("configuration swap failed");
							}
							await vault.keepOnly({ thing, tokens: [id] }, ctx).catch(() => {});
						} catch {
							throw forbidden("Enregistrement du jeton dans le coffre impossible.");
						} finally {
							bytes.fill(0);
						}
						await record("configure", "OK", ctx);
						return null;
					} finally {
						configuring = false;
					}
				},
			};
		},
	});
});
