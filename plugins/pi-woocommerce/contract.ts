import { admin, arr, bool, editor, int, method, obj, str } from "@earendil-works/pi-roam/v1";
import { woo } from "./plugin.ts";

export const labels = woo.messages({
  en: { title: "WooCommerce", read: "Search catalogue", setup: "Configure" },
  fr: { title: "WooCommerce", read: "Chercher dans le catalogue", setup: "Configurer" },
});
export const view = woo.view("catalog");
export const term = str({ min: 2, max: 80 });
export const results = obj({ products: arr(obj({ id: int(), name: str(), sku: str(), price: str(), stock: str() })) });
export const Catalog = woo.thing("catalog", {
  version: 1,
  make: { atLeast: admin },
  input: obj({}),
  state: { configured: bool() },
  methods: {
    configure: method(obj({ key: str({ max: 50 }), secret: str({ max: 50 }) })),
    search: method(obj({ query: term }), results),
  },
  ticks: {
    read: { label: labels.message("read"), gives: ["configured", "search"], atLeast: editor },
    setup: { label: labels.message("setup"), gives: ["read", "configure"], atLeast: admin },
  },
});
