// The WooCommerce plugin on the server: the catalog thing's values (the vault token, the journal), its methods, and the
// approval request type. The worker's gate raises the approvals; Things wakes the parked call when one settles.

import { randomUUID } from "node:crypto";
import { execute, Invalid, plan } from "./operations.ts";
import { callerKeyOf, defineFacet, forbidden, str, arr, obj } from "@earendil-works/pi-roam/v1";
import { OwnerAccess, serveRequestTypes, thingServer } from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { credential, search, ConnectionError, verifyWordpress, wordpressCredential } from "./catalog.ts";
import { Catalog, WooApproval } from "./contract.ts";
import { woo } from "./plugin.ts";

const Token = woo.thingValue(Catalog, "token", { version: 1, schema: str(), empty: "" });

/** Version 1 kept the confirmation queue beside the journal: approvals are requests now, the queue is dropped. */
export function migrateLedger(old: unknown, from: number): { history: string[] } {
	const stored = from === 1 && old !== null && typeof old === "object" && "history" in old ? old.history : undefined;
	return { history: Array.isArray(stored) ? stored.filter((line): line is string => typeof line === "string") : [] };
}

const Ledger = woo.thingValue(Catalog, "ledger", {
	version: 2,
	schema: obj({ history: arr(str()) }),
	empty: { history: [] },
	migrate: migrateLedger,
});

export default defineFacet((host, self) => {
	serveRequestTypes(self, [WooApproval]);
	thingServer(host, Catalog, {
		values: [Token, Ledger],
		implement: ({ self, thing, caller }) => {
			const token = Token.at(self, thing);
			const ledger = Ledger.at(self, thing);
			const actor = callerKeyOf(caller);
			const entry = (message: string) => `${new Date().toISOString()} · ${actor} · ${message}`;
			return {
				configured: () => self.derive([token.value], ([id]) => id !== ""),
				history: () => self.derive([ledger.value], ([l]) => l.history),
				operate: async ({ request }, ctx) => {
					const tokenId = token.value.value;
					if (!tokenId) throw forbidden("Boutique non configurée.");
					try {
						const p = plan(request);
						const id = randomUUID();
						const line = entry(`${p.read ? "Lecture" : "Envoi"} ${p.title} · ${id}`);
						await ledger.update(l => ({ history: [line, ...l.history].slice(0, 200) }), ctx);
						let result: string;
						try {
							result = await withSecret(await ctx.get(Secrets, {}), { thing, token: tokenId }, bytes => execute(p, bytes), ctx);
						} catch (e) {
							const error = e instanceof Invalid ? e.message : "Résultat incertain";
							const event = entry(`${error} · ${id}`);
							await ledger.update(l => ({ history: [event, ...l.history].slice(0, 200) }), ctx);
							throw new Invalid(`${error}. Vérifier la boutique avant de réessayer.`);
						}
						if (!p.read) {
							const event = entry(`Succès ${p.title} #${JSON.parse(result).id ?? "–"} · ${id}`);
							await ledger.update(l => ({ history: [event, ...l.history].slice(0, 200) }), ctx);
						}
						return result;
					} catch (e) {
						throw forbidden(e instanceof Invalid ? e.message : "Opération impossible. Vérifier la clé et les droits de la boutique.");
					}
				},
				wordpress: async ({ login, password }, ctx) => {
					if (caller.kind !== "person" || !(await ctx.get(OwnerAccess, { callerKey: callerKeyOf(caller) })).owner.value)
						throw forbidden("Configuration réservée au propriétaire.");
					let value: Uint8Array | undefined;
					try {
						value = wordpressCredential(login, password);
						await verifyWordpress(value);
						const vault = await ctx.get(Secrets, {});
						const current = token.value.value;
						if (current) return await vault.replace({ thing, token: current, value }, ctx);
						const id = await vault.put({ thing, value }, ctx);
						return await token.update(old => {
							if (old) throw forbidden("Configuration concurrente.");
							return id;
						}, ctx);
					} catch (e) {
						throw forbidden(e instanceof ConnectionError ? e.message : "Enregistrement dans le coffre impossible.");
					} finally {
						value?.fill(0);
					}
				},
				configure: async ({ key, secret }, ctx) => {
					if (caller.kind !== "person" || !(await ctx.get(OwnerAccess, { callerKey: callerKeyOf(caller) })).owner.value)
						throw forbidden("Configuration réservée au propriétaire.");
					const vault = await ctx.get(Secrets, {});
					const value = credential(key, secret);
					try {
						const current = token.value.value;
						if (current) return await vault.replace({ thing, token: current, value }, ctx);
						const id = await vault.put({ thing, value }, ctx);
						return await token.update(old => old || id, ctx);
					} finally {
						value.fill(0);
					}
				},
				search: async ({ query }, ctx) => {
					const id = token.value.value;
					if (!id) throw forbidden("Catalogue non configuré.");
					try {
						return await withSecret(await ctx.get(Secrets, {}), { thing, token: id }, bytes => search(query, bytes), ctx);
					} catch {
						throw forbidden("Lecture WooCommerce impossible. Vérifier la connexion et les droits.");
					}
				},
			};
		},
	});
});
