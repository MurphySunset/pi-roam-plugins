import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { kindServer } from "@earendil-works/pi-roam/v1/testing";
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
