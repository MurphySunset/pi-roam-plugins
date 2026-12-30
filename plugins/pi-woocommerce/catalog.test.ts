import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { kindServer, ids } from "@earendil-works/pi-roam/v1/testing";
import { credential, search } from "./catalog.ts";
import { Catalog } from "./contract.ts";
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
    });
    await k.role(k.pi, id, { kind: "person", person: person.person }, "admin");
    await k.holding(person, k.pi, id, async (ref, ctx) => {
      await assert.rejects(ref.configure!({ key: "", secret: "" }, ctx), /propriétaire/);
    });
  } finally { await k.close(); }
});

import { execute, plan } from "./operations.ts";
const op = (resource:string, action:string, args = {}) => plan(JSON.stringify({ resource, action, ...args }));
test("opérations courantes immédiates, routes bornées", async () => {
  const product = op("products","create",{data:{name:"Café",images:[{id:1}],regular_price:"12.50"}});
  assert.equal(product.confirm,false);
  assert.equal(JSON.parse(product.body!).status,"draft");
  const status = op("orders","update",{id:42,data:{status:"completed"}});
  assert.equal(status.confirm,false);
  assert.equal(status.method,"PUT");
  assert.equal(status.url.pathname,"/wp-json/wc/v3/orders/42");
  const result = await execute(status,bytes,async (url,init) => {
    assert.equal(init?.redirect,"error");
    assert.equal(init?.body,'{"status":"completed"}');
    return Response.json({id:42,status:"completed",billing:{email:"private"},order_key:"private"});
  });
  assert.deepEqual(JSON.parse(result),{id:42,status:"completed"});
  for (const r of ["customers","orders","products","coupons","sales","top","categories"]) assert.equal(op(r,"list").confirm,false);
  assert.equal(op("notes","create",{parent:42,data:{note:"hello",customer_note:false}}).confirm,false);
  assert.equal(op("variations","update",{parent:1,id:2,data:{stock_quantity:3}}).confirm,false);
});
test("confirmation limitée aux actions sensibles", () => {
  assert.ok(op("refunds","create",{parent:2,data:{amount:"1.00",reason:"test",api_refund:true}}).confirm);
  assert.equal(op("refunds","list",{parent:2}).confirm,false);
  assert.ok(op("products","delete",{id:1}).confirm);
  assert.ok(op("orders","batch",{data:[{id:1,status:"processing"}]}).confirm);
});
test("refus de routes, champs et identifiants non autorisés", () => {
  for (const bad of [() => op("../users","list"), () => op("customers","update",{id:1,data:{role:"administrator"}}),
    () => op("orders","update",{id:1,data:{status:"refunded"}}), () => op("products","create",{data:{name:"X",images:[{src:"url"}]}}),
    () => op("orders","get",{id:"1?foo"}), () => op("coupons","list",{_fields:"meta_data"}),
    () => op("refunds","create",{parent:2,data:{reason:"x"}}), () => op("orders","batch",{data:[{id:2,meta_data:[]}]})]) assert.throws(bad);
});

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
test("Editor : statut immédiat, suppression en attente et validation unique", async t => {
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
    await k.role(k.pi,id,{kind:"agent",session},"editor");
    const grants = await k.granted({kind:"worker",session},place,id);
    assert.ok(grants.includes("operate"));
    assert.ok(!grants.includes("decide"));
    const owner = (await k.things.persons(context))[0]!;
    await k.holding({kind:"person",person:owner.person,name:owner.name},k.pi,id, async (ref,ctx) => {
      await ref.configure!({key:`ck_${"0".repeat(40)}`,secret:`cs_${"1".repeat(40)}`},ctx);
    });
    const person = await k.person("Editor");
    await k.holding(person,k.pi,id,async (ref,ctx) => {
      await ref.operate!({request:JSON.stringify({resource:"orders",action:"update",id:42,data:{status:"completed"}})},ctx);
      assert.equal(http.mock.callCount(),1);
      const response = await ref.operate!({request:JSON.stringify({resource:"orders",action:"delete",id:42})},ctx);
      assert.equal(http.mock.callCount(),1);
      const decision = { id: response.match(/[0-9a-f-]{36}/)![0], approve:true };
      await ref.decide!(decision,ctx);
      await assert.rejects(ref.decide!(decision,ctx));
      assert.equal(http.mock.callCount(),2);
    });
  } finally { await k.close(); }
});
