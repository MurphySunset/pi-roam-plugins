import { admin, arr, bool, editor, int, method, obj, str } from "@earendil-works/pi-roam/v1";
import { woo } from "./plugin.ts";

export const labels = woo.messages({
  en: { title: "WooCommerce", read: "Manage shop", setup: "Configure" },
  fr: { title: "WooCommerce", read: "Gérer la boutique", setup: "Configurer" },
});
export const view = woo.view("catalog");
export const term = str({ min: 2, max: 80 });
export const results = obj({ products: arr(obj({ id: int(), name: str(), sku: str(), price: str(), stock: str() })) });
export const Pending = obj({ id: str(), actor: str(), request: str(), expires: str() });
export const Catalog = woo.thing("catalog", {
  version: 3,
  make: { atLeast: admin },
  input: obj({}),
  state: { configured: bool(), queue: arr(Pending), history: arr(str()) },
  methods: {
    operate: method(obj({ request: str({ max: 32000 }) }), str()),
    decide: method(obj({ id: str(), approve: bool() })),
    wordpress: method(obj({ login: str({ max: 64 }), password: str({ max: 128 }) })),
    configure: method(obj({ key: str({ max: 50 }), secret: str({ max: 50 }) })),
    search: method(obj({ query: term }), results),
  },
  ticks: {
    read: { label: labels.message("read"), gives: ["configured", "search", "operate"], atLeast: editor },
    review: { label: labels.message("read"), for: "people", gives: ["queue", "history", "decide"], atLeast: editor },
    setup: { label: labels.message("setup"), gives: ["read", "configure", "wordpress"], atLeast: admin },
  },
});
