import { Buffer } from "node:buffer";

type Row = Record<string, unknown>;
const routes = {
  products: "products", variations: "variations", categories: "products/categories",
  orders: "orders", notes: "notes", refunds: "refunds", customers: "customers", coupons: "coupons",
  sales: "reports/sales", top: "reports/top_sellers",
} as const;
type Resource = keyof typeof routes;
const address = "first_name last_name company address_1 address_2 postcode city state country phone email";
const stock = "sku regular_price sale_price manage_stock stock_quantity stock_status backorders weight description";
const fields: Record<Resource, string> = {
  products: `name slug type status short_description ${stock} images categories attributes virtual featured catalog_visibility`,
  variations: `status ${stock} image attributes virtual`,
  categories: "name slug parent description image",
  orders: "status customer_id billing shipping customer_note line_items shipping_lines coupon_lines payment_method payment_method_title",
  notes: "note customer_note", refunds: "amount reason api_refund",
  customers: "email first_name last_name billing shipping",
  coupons: "code amount discount_type description date_expires individual_use usage_limit usage_limit_per_user free_shipping exclude_sale_items minimum_amount maximum_amount product_ids excluded_product_ids",
  sales: "", top: "",
};
const summaries: Record<Resource, string> = {
  products: "name sku status price stock_status stock_quantity type", variations: "sku price stock_status stock_quantity attributes",
  categories: "name slug parent count", orders: "number date_created status total currency customer_id",
  notes: "author date_created note customer_note", refunds: "date_created amount reason refunded_by",
  customers: "email first_name last_name", coupons: "code amount discount_type usage_count date_expires",
  sales: "total_sales net_sales total_orders total_items total_tax total_shipping total_refunds total_discount totals",
  top: "product_id title quantity",
};
const nested: Record<string,string> = {
  billing: address, shipping: address.replace(" email", ""), image: "id", images: "id", categories: "id",
  attributes: "id name options option visible variation", line_items: "id product_id variation_id quantity subtotal total",
  shipping_lines: "id method_id method_title total", coupon_lines: "code",
};
const choices: Record<string,string[]> = {
  type: ["simple", "variable"], stock_status: ["instock","outofstock","onbackorder"],
  backorders: ["no","yes","notify"], catalog_visibility: ["visible","catalog","search","hidden"],
  discount_type: ["percent","fixed_cart","fixed_product"],
};
const statuses = (r: Resource) => r === "orders" ? ["pending","processing","on-hold","completed","cancelled","failed"] : ["draft","pending","private","publish"];
export class Invalid extends Error {}
function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Invalid(message);
}
function row(value: unknown): asserts value is Row {
  ensure(value && typeof value === "object" && !Array.isArray(value), "Objet JSON attendu");
}
function id(value: unknown): asserts value is number {
  ensure(typeof value === "number" && Number.isSafeInteger(value) && value > 0, "Identifiant positif attendu");
}
function validate(data: unknown, allowed: string, resource: Resource, child = false): asserts data is Row {
  row(data);
  ensure(Object.keys(data).length, "Objet vide");
  for (const [k,v] of Object.entries(data)) {
    ensure(allowed.split(" ").includes(k), `Champs autorisés : ${allowed}`);
    if (!child && Object.hasOwn(nested,k)) {
      const list = ["billing","shipping","image"].includes(k) ? [v] : v;
      ensure(Array.isArray(list) && list.length <= 50, `Liste invalide : ${k}`);
      for (const item of list) {
        validate(item,nested[k]!,resource,true);
        if (["images","image","categories"].includes(k)) id(item.id);
      }
    } else if (["product_ids","excluded_product_ids"].includes(k)) {
      ensure(Array.isArray(v) && v.length <= 100, "Liste d’identifiants attendue"); v.forEach(id);
    } else if (k === "options") {
      ensure(Array.isArray(v) && v.length <= 100 && v.every(x => typeof x === "string" && x.length <= 200), "Options invalides");
    } else if (["id","product_id","variation_id","customer_id"].includes(k)) id(v);
    else if (["parent","usage_limit","usage_limit_per_user","quantity","stock_quantity"].includes(k)) {
      ensure(typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && (k !== "quantity" || v > 0), `Entier invalide : ${k}`);
    } else if (["visible","variation","manage_stock","virtual","featured","individual_use","free_shipping","exclude_sale_items","api_refund"].includes(k) || (k === "customer_note" && resource === "notes")) {
      ensure(typeof v === "boolean", `Booléen attendu : ${k}`);
    } else {
      ensure(typeof v === "string" && v.length <= 20000, `Texte attendu : ${k}`);
      if (k === "status") ensure(statuses(resource).includes(v), "Statut invalide");
      if (Object.hasOwn(choices,k)) ensure(choices[k]!.includes(v), `Valeur invalide : ${k}`);
      if (["amount","regular_price","sale_price","total","subtotal","minimum_amount","maximum_amount"].includes(k))
        ensure(/^\d{1,9}(\.\d{1,2})?$/.test(v) || (k === "sale_price" && !v), "Montant décimal attendu (texte)");
    }
  }
}
export function plan(raw: string) {
  ensure(raw.length <= 32000, "Requête trop grande");
  let input: unknown;
  try { input = JSON.parse(raw); } catch { throw new Invalid("JSON invalide"); }
  row(input);
  const {resource, action, parent, data} = input;
  ensure(typeof resource === "string" && Object.hasOwn(routes,resource), "Ressource inconnue");
  const r = resource as Resource;
  const report = r === "sales" || r === "top";
  const read = action === "list" || action === "get";
  const batch = action === "batch";
  ensure(read || action === "create" || action === "update" || action === "delete" || batch, "Action inconnue");
  ensure(!report || action === "list", "Rapport en lecture seule");
  ensure(!["notes","refunds"].includes(r) || read || action === "create", "Ajout ou lecture uniquement");
  ensure(!(r === "customers" && action === "delete"), "Suppression de compte interdite");
  ensure(!batch || ["products","variations","orders","coupons"].includes(r), "Lot non autorisé");
  const single = ["get","update","delete"].includes(action);
  const sub = ["variations","notes","refunds"].includes(r);
  const keys = ["resource","action", ...(sub ? ["parent"] : []), ...(single ? ["id"] : []),
    ...(action === "list" ? report ? ["date_min","date_max"] : ["page","search","status","sku","customer","after","before","code"] : []),
    ...(!read && action !== "delete" ? ["data"] : [])];
  ensure(Object.keys(input).every(k => keys.includes(k)), `Paramètres autorisés : ${keys.join(", ")}`);
  let path: string = routes[r];
  if (sub) { id(parent); path = `${r === "variations" ? "products" : "orders"}/${parent}/${path}`; }
  if (single) { id(input.id); path += `/${input.id}`; }
  const url = new URL(`https://www.cafes-querry.com/wp-json/wc/v3/${path}${batch ? "/batch" : ""}`);
  const output = `id ${summaries[r]}${action === "get" ? ` ${fields[r]}${r === "products" ? " variations" : ""}` : ""}`.split(" ").filter(k => k && k !== "api_refund");
  if (!batch) url.searchParams.set("_fields", [...new Set(output)].join(","));
  if (action === "list") {
    if (!report) url.searchParams.set("per_page","20");
    for (const k of keys.slice(sub ? 3 : 2)) {
      const v = input[k]; if (v === undefined) continue;
      if (k === "page" || k === "customer") { id(v); ensure(k !== "customer" || r === "orders", "Filtre client réservé aux commandes"); }
      else {
        ensure(typeof v === "string" && v.length > 0 && v.length <= 150, "Filtre invalide");
        if (k === "status") ensure(["products","orders","variations"].includes(r) && [...statuses(r),...(r === "orders" ? ["refunded"] : [])].includes(v), "Statut invalide");
        if (k === "sku") ensure(["products","variations"].includes(r), "Filtre UGS invalide");
        if (k === "code") ensure(r === "coupons", "Filtre code invalide");
        if (k.startsWith("date_")) ensure(/^\d{4}-\d\d-\d\d$/.test(v), "Date AAAA-MM-JJ attendue");
      }
      url.searchParams.set(k,String(v));
    }
  } else if (action === "delete") {
    url.searchParams.set("force", r === "categories" ? "true" : "false");
  } else if (batch) {
    ensure(Array.isArray(data) && data.length > 0 && data.length <= 20, "Lot de 1 à 20 modifications attendu");
    for (const item of data) { validate(item,`id ${fields[r]}`,r); id(item.id); ensure(Object.keys(item).length > 1,"Modification vide"); }
    ensure(new Set(data.map(x => x.id)).size === data.length,"Identifiant en double");
  } else if (!read) {
    validate(data,fields[r],r);
    if (r === "customers" && action === "update") ensure(!("email" in data), "Identifiant de connexion non modifiable");
    if (action === "create") {
      const required = ({ products: "name", categories: "name", notes: "note", customers: "email", coupons: "code" } as Record<string,string>)[r];
      if (required) ensure(typeof data[required] === "string" && data[required].trim(), `Champ requis : ${required}`);
      if (r === "refunds") ensure(Number(data.amount) > 0 && typeof data.api_refund === "boolean" && data.reason, "Préciser amount, reason et api_refund (paiement réel si true)");
      if (r === "products" || r === "variations") data.status ??= "draft";
    }
  }
  return { url, read, batch, confirm: batch || action === "delete" || (r === "refunds" && action === "create"), output, resource:r, title: `${action} ${path}`, preview: JSON.stringify(input,null,2),
    method: read ? "GET" : action === "update" ? "PUT" : action === "delete" ? "DELETE" : "POST",
    body: data === undefined ? undefined : JSON.stringify(batch ? {update:data} : data) };
}

function project(value: unknown, keys: string[]): Row {
  row(value);
  const out: Row = {};
  for (const k of keys) {
    const v = value[k]; if (v === undefined) continue;
    if (Object.hasOwn(nested,k)) {
      const allowed = `${nested[k]} name src sku`.split(" ");
      out[k] = Array.isArray(v) ? v.map(x => project(x,allowed)) : v === null ? null : project(v,allowed);
    } else if (k === "totals" || k === "variations" || k === "options" || k.endsWith("_ids") || typeof v !== "object" || v === null) out[k] = v;
  }
  return out;
}
export async function execute(p: ReturnType<typeof plan>, bytes: Uint8Array, request = fetch) {
  const response = await request(p.url, { method:p.method, body:p.body, redirect:"error", signal:AbortSignal.timeout(20000),
    headers:{ Authorization:`Basic ${Buffer.from(bytes).toString("base64")}`, "Content-Type":"application/json" } });
  if (!response.ok) throw new Invalid(`WooCommerce HTTP ${response.status}`);
  const payload = await response.json();
  if (!p.read && !p.batch) ensure(Number.isSafeInteger(payload?.id) && payload.id > 0, "Résultat incertain, vérifier la boutique");
  if (p.batch) {
    ensure(Array.isArray(payload.update) && payload.update.length === JSON.parse(p.body!).update.length,"Lot incomplet, vérifier la boutique");
    return JSON.stringify(payload.update.map((x: Row) => ({id:x.id, ok:!x.error && !!x.id})));
  }
  const result = Array.isArray(payload) ? payload.map(x => project(x,p.output)) : project(payload,p.output);
  const text = JSON.stringify(result);
  ensure(text.length <= 100000,"Réponse trop longue, restreindre la recherche");
  return text;
}
