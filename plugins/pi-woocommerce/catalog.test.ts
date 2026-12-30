import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { kindServer, ids } from "@earendil-works/pi-roam/v1/testing";
import { approvalOf } from "./approval.ts";
import { credential, search } from "./catalog.ts";
import { Catalog, WooApproval } from "./contract.ts";
import { execute, Invalid, plan } from "./operations.ts";
import server from "./server.ts";
import { woo } from "./plugin.ts";

const bytes = credential(`ck_${"0".repeat(40)}`, `cs_${"1".repeat(40)}`);
test("GET borné, sans redirection ni champs privés", async () => {
  const query = "abc&status=draft#";
  const product = { id: 1, name: "ABC", stock_status: "instock", price: "10", sku: "A", status: "publish",
    post_password: "", catalog_visibility: "visible", meta_data: ["private"] };
  const result = await search(query, bytes, async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin + url.pathname, "https://www.cafes-querry.com/wp-json/wc/v3/products");
    assert.equal(url.searchParams.get("search"), query);
    assert.deepEqual(url.searchParams.getAll("status"), ["publish"]);
    assert.equal(init?.method, "GET");
    assert.equal(init?.redirect, "error");
    return Response.json([product, { ...product, status: "draft" }, { ...product, post_password: "x" },
      { ...product, catalog_visibility: "hidden" }]);
  });
  assert.deepEqual(result.products, [{ id: 1, name: "ABC", sku: "A", price: "10", stock: "instock" }]);
});
test("entrée invalide et erreur distante", async () => {
  assert.throws(() => credential("foo", "bar"));
  await assert.rejects(search("  ", bytes, async () => assert.fail()), /invalide/);
  await assert.rejects(search("abc", bytes, async () => new Response("private", { status: 401 })), /indisponible/);
});
test("un Editor ne peut pas configurer ni interroger sans clé", async () => {
  const root = fileURLToPath(new URL("./", import.meta.url));
  const k = await kindServer({ name: woo.name, root, server }, Catalog, context);
  try {
    const id = await k.thingIn(k.pi, "Woo", {});
    const person = await k.person("Editor");
    await k.holding(person, k.pi, id, async (ref, ctx) => {
      assert.equal(ref.configured!.value, false);
      await assert.rejects(ref.search!({ query: "abc" }, ctx), /non configuré/);
      assert.equal(ref.configure, undefined);
      assert.equal(ref.wordpress, undefined);
    });
    await k.role(k.pi, id, { kind: "person", person: person.person }, "admin");
    await k.holding(person, k.pi, id, async (ref, ctx) => {
      await assert.rejects(ref.configure!({ key: "", secret: "" }, ctx), /propriétaire/);
      await assert.rejects(ref.wordpress!({login:"agent",password:""},ctx), /propriétaire/);
    });
  } finally { await k.close(); }
});

test("requête REST générique : méthode, route, query, body complet", async () => {
  const list = plan(JSON.stringify({ method: "GET", path: "/wc/v3/products/", query: { search: "café", per_page: 20, include: [1, 2] } }));
  assert.equal(list.url.origin + list.url.pathname, "https://www.cafes-querry.com/wp-json/wc/v3/products");
  assert.equal(list.url.searchParams.get("search"), "café");
  assert.equal(list.url.searchParams.get("per_page"), "20");
  assert.deepEqual(list.url.searchParams.getAll("include"), ["1", "2"]);
  assert.equal(list.confirm, false);
  assert.equal(list.read, true);
  const write = plan(JSON.stringify({ method: "POST", path: "wc/v3/products", body: {
    name: "Café", brands: [{ id: 1 }], dimensions: { length: "7", width: "4.5", height: "20" },
    meta_data: [{ key: "_cq_toolkit_heat_sensitive", value: "yes" }], tax_class: "tva-5-5",
  } }));
  assert.equal(write.confirm, false);
  assert.equal(write.read, false);
  assert.deepEqual(JSON.parse(write.body!).meta_data, [{ key: "_cq_toolkit_heat_sensitive", value: "yes" }]);
  const result = await execute(write, bytes, async (url, init) => {
    assert.equal(init?.method, "POST");
    assert.equal(init?.redirect, "error");
    assert.equal(new Headers(init?.headers).get("Content-Type"), "application/json");
    assert.equal(new Headers(init?.headers).get("Authorization"), `Basic ${Buffer.from(bytes).toString("base64")}`);
    assert.equal(String(url), "https://www.cafes-querry.com/wp-json/wc/v3/products");
    return Response.json({ id: 42, status: "draft" });
  });
  assert.deepEqual(JSON.parse(result), { id: 42, status: "draft" });
});
test("erreur HTTP : statut, code et message WordPress", async () => {
  const p = plan(JSON.stringify({ method: "POST", path: "wc/v3/products", body: { sku: "X" } }));
  await assert.rejects(execute(p, bytes, async () => Response.json(
    { code: "woocommerce_rest_product_invalid_sku", message: "SKU déjà utilisé" }, { status: 400 })),
    /HTTP 400 — woocommerce_rest_product_invalid_sku : SKU déjà utilisé/);
  await assert.rejects(execute(p, bytes, async () => new Response("private", { status: 401 })), /HTTP 401$/);
});
test("confirmation limitée aux actions sensibles", () => {
  for (const r of [
    { method: "GET", path: "wc/v3/products/42" },
    { method: "OPTIONS", path: "wc/v3/products" },
    { method: "POST", path: "wc/v3/products", body: { name: "Café" } },
    { method: "PUT", path: "wc/v3/products/42", body: { name: "Café" } },
    { method: "POST", path: "wc/v3/orders/42/notes", body: { note: "hello" } },
    { method: "POST", path: "wp/v2/pages", body: { title: "Brouillon", status: "draft" } },
  ]) assert.equal(plan(JSON.stringify(r)).confirm, false, r.path);
  for (const r of [
    { method: "DELETE", path: "wc/v3/products/42" },
    { method: "POST", path: "wc/v3/products/batch", body: { update: [{ id: 1 }] } },
    { method: "POST", path: "wp/v2/batch", body: { requests: [] } },
    { method: "POST", path: "wc/v3/orders/10542/refunds", body: { amount: "24.90", reason: "test", api_refund: true } },
  ]) assert.equal(plan(JSON.stringify(r)).confirm, true, r.path);
});
test("refus des requêtes mal formées", () => {
  const bad = [
    "not json", "[]", "{}",
    JSON.stringify({ path: "wc/v3/products" , method: "TRACE" }),
    JSON.stringify({ method: "GET", path: "wc/v3/../../wp/v2/users" }),
    JSON.stringify({ method: "GET", path: "wc/v3/products?x=1" }),
    JSON.stringify({ method: "GET", path: "https://evil.example/x" }),
    JSON.stringify({ method: "GET", path: "wc/v3/products//1" }),
    JSON.stringify({ method: "GET", path: "wc/v3/products", body: { a: 1 } }),
    JSON.stringify({ method: "PUT", path: "wp/v2/media", file: "C:/x.webp" }),
    JSON.stringify({ method: "GET", path: "wc/v3/products", query: { a: { b: 1 } } }),
    JSON.stringify({ resource: "products", action: "list" }),
  ];
  for (const raw of bad) assert.throws(() => plan(raw), Invalid, raw);
});
test("téléversement multipart d’un fichier local", async () => {
  const folder = await mkdtemp(join(tmpdir(), "woo-"));
  const file = join(folder, "visuel test.webp");
  await writeFile(file, new Uint8Array([1, 2, 3]));
  const p = plan(JSON.stringify({ method: "POST", path: "wp/v2/media", file, body: { title: "Visuel", alt_text: "Sac de café", post: 42 } }));
  assert.equal(p.confirm, false);
  assert.equal(p.upload?.name, "visuel test.webp");
  await execute(p, bytes, async (_url, init) => {
    assert.equal(init?.method, "POST");
    assert.ok(init?.body instanceof FormData);
    const form = init.body as FormData;
    assert.equal(form.get("title"), "Visuel");
    assert.equal(form.get("alt_text"), "Sac de café");
    assert.equal(form.get("post"), "42");
    const uploaded = form.get("file") as File;
    assert.equal(uploaded.name, "visuel test.webp");
    assert.equal(uploaded.type, "image/webp");
    return Response.json({ id: 123 });
  });
  const missing = plan(JSON.stringify({ method: "POST", path: "wp/v2/media", file: join(folder, "absent.png") }));
  await assert.rejects(execute(missing, bytes, async () => assert.fail()), /Fichier illisible/);
});

test("approbation : résumé, avertissements et requête des seules opérations sensibles", () => {
  assert.equal(approvalOf(JSON.stringify({ method: "GET", path: "wc/v3/orders" })), undefined);
  assert.equal(approvalOf(JSON.stringify({ method: "POST", path: "wc/v3/products", body: { name: "Café" } })), undefined);
  assert.equal(approvalOf("not json"), undefined);
  assert.equal(approvalOf(undefined), undefined);
  const del = approvalOf(JSON.stringify({ method: "DELETE", path: "wc/v3/products/218" }));
  assert.equal(del?.summary, "Supprimer le produit #218");
  assert.match(del?.warning ?? "", /irréversible/);
  assert.match(del?.payload ?? "", /"path": "wc\/v3\/products\/218"/);
  const refund = approvalOf(JSON.stringify({ method: "POST", path: "wc/v3/orders/10542/refunds", body: { amount: "24.90", reason: "Colis endommagé", api_refund: true } }));
  assert.equal(refund?.summary, "Rembourser la commande #10542 (24.90 €)");
  assert.match(refund?.warning ?? "", /passerelle/);
  const manual = approvalOf(JSON.stringify({ method: "POST", path: "wc/v3/orders/10542/refunds", body: { amount: "24.90", reason: "Geste", api_refund: false } }));
  assert.match(manual?.warning ?? "", /aucun virement/);
  const batch = approvalOf(JSON.stringify({ method: "POST", path: "wc/v3/orders/batch", body: { update: [{ id: 1, status: "completed" }, { id: 2, status: "processing" }] } }));
  assert.equal(batch?.summary, "Modifier 2 en lot : wc/v3/orders/batch");
  assert.match(batch?.warning ?? "", /Lot non atomique/);
  assert.match(batch?.warning ?? "", /e-mails/);
  // La demande : levée par les agents d'une session, répondue par une personne de la session, le règlement réveille l'appel.
  assert.equal(WooApproval.raisedBy, "agents");
  assert.equal(WooApproval.workerRaise, true);
  assert.equal(WooApproval.notice, false);
  assert.equal(WooApproval.atLeast, "participant");
  assert.equal(WooApproval.describeInput({ summary: "Supprimer le produit #218", warning: "", payload: "{}" }), "Supprimer le produit #218");
});

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
test("Editor : lectures et écritures immédiates ; plus de file ni de decide sur l'objet", async t => {
  const root = fileURLToPath(new URL("./", import.meta.url));
  const unused = async (): Promise<never> => {throw Error("unused");};
  const vault = defineFacet(host => host.serve(Secrets, () => ({
    put: async () => "mock", get: async () => new Uint8Array(bytes), replace: unused, remove: unused,
    keepOnly: unused, seal: unused, unseal: unused, stageRecoveryKey: unused, unstageRecoveryKey: unused,
  })));
  const http = t.mock.method(globalThis,"fetch",async () => Response.json({id:42,status:"completed"}));
  const k = await kindServer({ name: woo.name, root, server }, Catalog, context,[{name:"pi.secrets",facet:vault}]);
  try {
    const id = await k.thingIn(k.pi,"Woo",{});
    const session = ids.session("woo");
    const place = await k.workspace(session);
    // Aucun rôle sur l'objet : l'agent tient operate et search de sa seule session (Editor de sa session, plafonné
    // Participant sur l'objet qui vit au-dessus, le tick read l'accordant aux agents dès Participant).
    const grants = await k.granted({kind:"worker",session},place,id);
    assert.ok(grants.includes("operate"));
    assert.ok(grants.includes("search"));
    assert.ok(grants.includes("configured"));
    assert.ok(!grants.includes("configure"));
    assert.ok(!grants.includes("wordpress"));
    assert.ok(!grants.includes("decide"));
    const owner = (await k.things.persons(context))[0]!;
    await k.holding({kind:"person",person:owner.person,name:owner.name},k.pi,id, async (ref,ctx) => {
      await ref.configure!({key:`ck_${"0".repeat(40)}`,secret:`cs_${"1".repeat(40)}`},ctx);
    });
    const person = await k.person("Editor");
    await k.holding(person,k.pi,id,async (ref,ctx) => {
      assert.ok(!("decide" in ref));
      await ref.operate!({request:JSON.stringify({method:"PUT",path:"wc/v3/orders/42",body:{status:"completed"}})},ctx);
      assert.equal(http.mock.callCount(),1);
      const response = await ref.operate!({request:JSON.stringify({method:"DELETE",path:"wc/v3/orders/42"})},ctx);
      assert.deepEqual(JSON.parse(response), { id: 42, status: "completed" });
      assert.equal(http.mock.callCount(),2);
    });
  } finally { await k.close(); }
});

import { migrateLedger } from "./server.ts";
test("journal : la file de la version 1 est retirée, l'historique reste", () => {
  assert.deepEqual(migrateLedger({ queue: [{ id: "x" }], history: ["a", "b"] }, 1), { history: ["a", "b"] });
  assert.deepEqual(migrateLedger({}, 1), { history: [] });
  assert.deepEqual(migrateLedger(null, 1), { history: [] });
});

import { verifyWordpress, wordpressCredential } from "./catalog.ts";
const example = Array(6).fill("aB12").join(" ");
test("WordPress : espaces retirés et trois GET bornés", async () => {
  const value = wordpressCredential(" agent ",example);
  assert.equal(value.toString(),`agent:${"aB12".repeat(6)}`);
  assert.throws(() => wordpressCredential("a:b",example));
  assert.throws(() => wordpressCredential("agent","short"));
  const urls: string[] = [];
  await verifyWordpress(value, async (input,init) => {
    assert.equal(init?.method,"GET");
    assert.equal(init?.redirect,"error");
    assert.equal(new Headers(init?.headers).get("Authorization"),`Basic ${value.toString("base64")}`);
    const url = new URL(String(input));
    assert.equal(url.origin,"https://www.cafes-querry.com");
    assert.equal(url.searchParams.get("_fields"),"id");
    urls.push(url.pathname);
    return Response.json(urls.length === 1 ? {id:123} : []);
  });
  assert.deepEqual(urls,["/wp-json/wp/v2/users/me","/wp-json/wc/v3/products","/wp-json/wc/v3/orders"]);
});
test("WordPress : refus WooCommerce sans divulgation ni remplacement, puis authentification de la boutique", async t => {
  const root = fileURLToPath(new URL("./", import.meta.url));
  let saved = "";
  const unused = async (): Promise<never> => {throw Error("unused");};
  const vault = defineFacet(host => host.serve(Secrets, () => ({
    put: async ({value}) => {saved = Buffer.from(value).toString(); return "mock";},
    get: async () => new Uint8Array(Buffer.from(saved)),
    replace: async ({value}) => {saved = Buffer.from(value).toString(); return null;}, remove: unused,
    keepOnly: unused, seal: unused, unseal: unused, stageRecoveryKey: unused, unstageRecoveryKey: unused,
  })));
  let denied = true;
  t.mock.method(globalThis,"fetch",async (input:unknown,init:RequestInit) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/me")) return Response.json({id:123});
    if (url.pathname.endsWith("/orders") && denied) return new Response("private",{status:403});
    if (url.pathname.endsWith("/42")) {
      assert.equal(new Headers(init.headers).get("Authorization"),`Basic ${Buffer.from(saved).toString("base64")}`);
      return Response.json({id:42});
    }
    return Response.json([]);
  });
  const k = await kindServer({name:woo.name,root,server},Catalog,context,[{name:"pi.secrets",facet:vault}]);
  try {
    const id = await k.thingIn(k.pi,"Woo",{});
    const owner = (await k.things.persons(context))[0]!;
    await k.holding({kind:"person",person:owner.person,name:owner.name},k.pi,id, async (ref,ctx) => {
      await ref.configure!({key:`ck_${"0".repeat(40)}`,secret:`cs_${"1".repeat(40)}`},ctx);
      const old = saved;
      const credentials = {login:"agent",password:example};
      await assert.rejects(ref.wordpress!(credentials,ctx), e => /commandes : HTTP 403/.test(String(e)) && !String(e).includes("private"));
      assert.equal(saved,old);
      denied = false;
      await ref.wordpress!(credentials,ctx);
      assert.equal(saved,`agent:${"aB12".repeat(6)}`);
      assert.equal(await ref.operate!({request:JSON.stringify({method:"GET", path:"wc/v3/orders/42"})},ctx),'{"id":42}');
    });
  } finally { await k.close(); }
});
