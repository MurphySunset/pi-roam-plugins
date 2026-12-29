import { test } from "node:test";
import assert from "node:assert/strict";
import { images } from "../images.ts";
test("relative, encoded spaces and Windows", () =>
	assert.deepEqual(
		[...images("![a](x%20y.jpg) ![b](C:\\work\\b.PNG)")],
		[
			["x y.jpg", "a"],
			["C:\\work\\b.PNG", "b"],
		],
	));
test("ignore code and links", () =>
	assert.equal(
		images("`![x](a.png)` [a](a.jpg)\n```\n![b](b.png)\n```").size,
		0,
	));
test("reject unsafe locations and unsupported formats", () => {
	for (const path of [
		"../a.png",
		"%2e%2e/a.png",
		"https://test/x.jpg",
		"//host/a.png",
		"file:///c:/a.png",
		"a.svg",
		"data:foo.png",
		"\\\\host\\x.jpg",
	])
		assert.equal(images(`![a](${path})`).size, 0, path);
});
test("deduplicate and bound", () =>
	assert.equal(
		images(
			"112345"
				.split("")
				.map((x) => `![](${x}.webp)`)
				.join(" "),
		).size,
		4,
	));
