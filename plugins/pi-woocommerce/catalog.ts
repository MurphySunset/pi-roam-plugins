import { Buffer } from "node:buffer";

export function credential(key: string, secret: string) {
  if (!/^ck_[a-f0-9]{40}$/.test(key) || !/^cs_[a-f0-9]{40}$/.test(secret)) throw Error("Identifiants invalides");
  return Buffer.from(`${key}:${secret}`);
}

export async function search(query: string, bytes: Uint8Array, request = fetch) {
  if (query.trim().length < 2 || query.length > 80) throw Error("Recherche invalide");
  const url = new URL("https://www.cafes-querry.com/wp-json/wc/v3/products");
  url.search = new URLSearchParams({ search: query.trim(), status: "publish", context: "view", per_page: "10",
    _fields: "id,name,sku,price,stock_status,status,catalog_visibility,post_password" }).toString();
  const response = await request(url, {
    method: "GET", redirect: "error", signal: AbortSignal.timeout(10000),
    headers: { Authorization: `Basic ${Buffer.from(bytes).toString("base64")}` },
  });
  if (!response.ok) throw Error("WooCommerce indisponible");
  const rows = await response.json();
  if (!Array.isArray(rows)) throw Error("Réponse invalide");
  const products = rows.slice(0, 10).filter(p => p.status === "publish" && p.post_password === "" &&
    ["visible", "search", "catalog"].includes(p.catalog_visibility) && Number.isSafeInteger(p.id) && p.id > 0 &&
    [p.name, p.sku, p.price, p.stock_status].every(v => typeof v === "string" && v.length <= 512))
    .map(p => ({ id: p.id, name: p.name, sku: p.sku, price: p.price, stock: p.stock_status }));
  return { products };
}
