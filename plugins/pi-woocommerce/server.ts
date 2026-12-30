import { randomUUID } from "node:crypto";
import { execute, Invalid, plan } from "./operations.ts";
import { callerKeyOf, defineFacet, forbidden, str, arr, obj, type Static } from "@earendil-works/pi-roam/v1";
import { OwnerAccess, thingServer } from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { credential, search, ConnectionError, verifyWordpress, wordpressCredential } from "./catalog.ts";
import { Catalog, Pending } from "./contract.ts";
import { woo } from "./plugin.ts";

const Token = woo.thingValue(Catalog, "token", { version: 1, schema: str(), empty: "" });
const Ledger = woo.thingValue(Catalog, "ledger", { version: 1, schema: obj({ queue: arr(Pending), history: arr(str()) }), empty: { queue: [], history: [] } });
export default defineFacet(host => {
  thingServer(host, Catalog, {
    values: [Token, Ledger],
    implement: ({ self, thing, caller }) => {
      const token = Token.at(self, thing);
      const ledger = Ledger.at(self, thing);
      const actor = callerKeyOf(caller);
      const entry = (message: string) => `${new Date().toISOString()} · ${actor} · ${message}`;
      return {
        configured: () => self.derive([token.value], ([id]) => id !== ""),
        queue: () => self.derive([ledger.value], ([l]) => l.queue),
        history: () => self.derive([ledger.value], ([l]) => l.history),
        operate: async ({ request }, ctx) => {
          const tokenId = token.value.value;
          if (!tokenId) throw forbidden("Boutique non configurée.");
          try {
            const p = plan(request);
            const id = randomUUID();
            const now = Date.now();
            const expires = new Date(now + 15 * 60000).toISOString();
            const line = entry(`${p.read ? "Lecture" : p.confirm ? "Proposition" : "Envoi"} ${p.title} · ${id}`);
            await ledger.update(l => {
              const queue = l.queue.filter(q => Date.parse(q.expires) > now);
              if (p.confirm) {
                if (queue.length >= 10) throw forbidden("Dix validations en attente.");
                queue.push({ id, actor, request: JSON.stringify(JSON.parse(p.preview)), expires });
              }
              return { queue, history: [line, ...l.history].slice(0,200) };
            }, ctx);
            if (p.confirm) return `Non exécuté. Valider ${id} dans la vue WooCommerce avant ${expires}.`;
            let result: string;
            try {
              result = await withSecret(await ctx.get(Secrets, {}), { thing, token: tokenId }, bytes => execute(p,bytes), ctx);
            } catch (e) {
              const error = e instanceof Invalid ? e.message : "Résultat incertain";
              const event = entry(`${error} · ${id}`);
              await ledger.update(l => ({queue:l.queue, history:[event,...l.history].slice(0,200)}),ctx);
              throw new Invalid(`${error}. Vérifier la boutique avant de réessayer.`);
            }
            if (!p.read) {
              const event = entry(`Succès ${p.title} #${JSON.parse(result).id} · ${id}`);
              await ledger.update(l => ({queue:l.queue, history:[event,...l.history].slice(0,200)}),ctx);
            }
            return result;
          } catch (e) { throw forbidden(e instanceof Invalid ? e.message : "Opération impossible. Vérifier la clé et la file de validation."); }
        },
        decide: async ({ id, approve }, ctx) => {
          if (caller.kind !== "person") throw forbidden("Validation humaine requise.");
          const tokenId = token.value.value;
          if (!tokenId) throw forbidden("Boutique non configurée.");
          let selected: Static<typeof Pending> | undefined;
          const line = entry(`${approve ? "Validation" : "Refus"} · ${id}`);
          // Consume atomically before HTTP. Never retry a write on timeout.
          await ledger.update(l => {
            const q = l.queue.find(item => item.id === id);
            if (!q) throw forbidden("Demande introuvable ou déjà traitée.");
            selected = { ...q };
            return { queue: l.queue.filter(item => item.id !== id), history:[line,...l.history].slice(0,200) };
          }, ctx);
          if (!approve || !selected) return null;
          const item = selected as Static<typeof Pending>;
          let outcome: string;
          let failed = false;
          try {
            const p = plan(item.request);
            if (!p.confirm || Date.parse(item.expires) <= Date.now()) throw new Invalid("Demande expirée ou invalide");
            const result = JSON.parse(await withSecret(await ctx.get(Secrets, {}), { thing, token: tokenId }, bytes => execute(p,bytes), ctx));
            failed = p.batch && result.some((x:{ok:boolean}) => !x.ok);
            outcome = `${failed ? "Lot partiel" : "Succès"} ${p.title} · ${p.batch ? JSON.stringify(result) : `#${result.id ?? "–"}`}`;
          } catch (e) {
            failed = true;
            outcome = e instanceof Invalid ? e.message : "Résultat incertain";
          }
          const resultLine = entry(`${outcome} · ${id}`);
          await ledger.update(l => ({ queue:l.queue, history:[resultLine,...l.history].slice(0,200) }),ctx);
          if (failed) throw forbidden(`${outcome}. Vérifier la boutique avant toute nouvelle tentative.`);
          return null;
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
          } finally { value?.fill(0); }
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
          } finally { value.fill(0); }
        },
        search: async ({ query }, ctx) => {
          const id = token.value.value;
          if (!id) throw forbidden("Catalogue non configuré.");
          try {
            return await withSecret(await ctx.get(Secrets, {}), { thing, token: id }, bytes => search(query, bytes), ctx);
          } catch { throw forbidden("Lecture WooCommerce impossible. Vérifier la connexion et les droits."); }
        },
      };
    },
  });
});
