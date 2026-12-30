import { test } from "node:test";
import assert from "node:assert/strict";
import { select, key } from "../filter.ts";
const rows = ["a", "b"].map((p) => ({ id: key(p, "gpt"), label: p + " GPT" }));
const fav = [rows[1].id];
test("no preferences and stale preferences show all", () => {
  for (const f of [[], ["gone"]])
    assert.deepEqual(select(rows, f, false, ""), rows);
});
test("favorites distinguish logins", () =>
  assert.deepEqual(select(rows, fav, false, ""), [rows[1]]));
test("all restores results and search respects filter", () => {
  assert.deepEqual(select(rows, fav, true, "gpt A"), [rows[0]]);
  assert.deepEqual(select(rows, fav, false, "A"), []);
});
