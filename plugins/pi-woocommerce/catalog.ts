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

export class ConnectionError extends Error {}

export function wordpressCredential(login: string, password: string) {
  const user = login.trim();
  const compact = password.replace(/\s/g, "");
  if (!user || user.length > 60 || /[:\x00-\x1f\x7f]/.test(user) || !/^[A-Za-z0-9]{24}$/.test(compact)) {
    throw new ConnectionError("Identifiant ou mot de passe d’application WordPress invalide (24 caractères, hors espaces).");
  }
  return Buffer.from(`${user}:${compact}`, "utf8");
}

// Only the ID is requested. Never forward credentials through a redirect or expose remote error bodies.
export async function verifyWordpress(value: Uint8Array, request = fetch) {
  const checks = [
    ["WordPress", "wp/v2/users/me?_fields=id"],
    ["WooCommerce · produits", "wc/v3/products?per_page=1&_fields=id"],
    ["WooCommerce · commandes", "wc/v3/orders?per_page=1&_fields=id"],
  ] as const;
  for (const [label, path] of checks) {
    try {
      const response = await request(`https://www.cafes-querry.com/wp-json/${path}`, {
        method: "GET", redirect: "error", signal: AbortSignal.timeout(8000),
        headers: { Authorization: `Basic ${Buffer.from(value).toString("base64")}` },
      });
      if (!response.ok) throw new ConnectionError(`${label} : HTTP ${response.status}. Vérifier les identifiants et les permissions.`);
      const data = await response.json();
      const valid = (row: {id?:number} | null) => Number.isSafeInteger(row?.id) && Number(row?.id) > 0;
      if (label === "WordPress" ? !valid(data) : !Array.isArray(data) || !data.every(valid)) {
        throw new ConnectionError(`${label} : réponse inattendue.`);
      }
    } catch (e) {
      if (e instanceof ConnectionError) throw e;
      throw new ConnectionError(`${label} : connexion impossible ou réponse invalide.`);
    }
  }
}
