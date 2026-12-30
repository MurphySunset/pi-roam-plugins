import { callerKeyOf, defineFacet, forbidden, str } from "@earendil-works/pi-roam/v1";
import { OwnerAccess, thingServer } from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { credential, search } from "./catalog.ts";
import { Catalog } from "./contract.ts";
import { woo } from "./plugin.ts";

const Token = woo.thingValue(Catalog, "token", { version: 1, schema: str(), empty: "" });
export default defineFacet(host => {
  thingServer(host, Catalog, {
    values: [Token],
    implement: ({ self, thing, caller }) => {
      const token = Token.at(self, thing);
      return {
        configured: () => self.derive([token.value], ([id]) => id !== ""),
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
