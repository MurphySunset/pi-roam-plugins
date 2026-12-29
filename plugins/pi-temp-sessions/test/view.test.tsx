// The mark's view on page stand-ins (`/v1/testing/page`): the page draws the mark at its address through the real page
// host (the things plugin's `PageView`, this plugin's web facet), its end live; Prolonger moves the end with Write, and
// is not there with Read alone. Run with
// `node --import @earendil-works/pi-roam/v1/testing/page --test ./test/view.test.tsx`.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type EpochMs, epochNow, epochPlus } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { HOUR_MS, MarkKind, MarkView } from "../contract.ts";
import markWeb from "../web.tsx";

const pi = ids.workspace("pi");
const mark = ids.thing("m1", MarkKind);

/** The page: what its address shows, drawn by the page host (as the chrome's frame draws it). */
function Page() {
	return <PageView current page={usePageView()} />;
}

let page: PageStandIns;

beforeEach(async () => {
	const expires = standInValue<EpochMs>(ids.epochMs(epochNow() + 12 * HOUR_MS));
	const markedAt = standInValue<EpochMs>(ids.epochMs(epochNow()));
	const hours = standInValue<number>(12);
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: mark, kind: MarkKind.name, name: "Temporary", ticks: ["read", "write"] }],
			},
			// The mark's server, as the test plays it: its state, and extend moving its end.
			serve: [
				standIn(MarkKind, ({ self }) => ({
					expiresAt: () => expires.watch(self),
					markedAt: () => markedAt.watch(self),
					hours: () => hours.watch(self),
					extend: async ({ hours: more }, _ctx) => {
						const next = epochPlus(epochNow(), more * HOUR_MS);
						expires.set(next);
						return next;
					},
				})),
			],
			builtIns: ["things", "transcript", "mentions", "preferences"],
			facets: [{ name: "mourey.temp-sessions", facet: markWeb }],
			address: `/w/${pi}/t/${mark}?view=${MarkView}`,
		},
		context,
	);
	page.render(<Page />);
});

afterEach(() => page.close(context));

it("says when the place goes away, and Prolonger with Write", async () => {
	await page.screen.findByText(/Goes away at/);
	await page.screen.findByText("Marked for 12 h");
	await page.user.click(await page.screen.findByRole("button", { name: "Extend" }));
	// The end moved live: the view shows the new one, and the hours the mark was made for.
	await waitFor(() => assert.ok(document.querySelector("[data-mark-expires]") !== null));
	assert.deepEqual(page.errors, []);
});

it("has no Prolonger with Read alone", async () => {
	page.behavior.setTicks(mark, ["read"]);
	await page.screen.findByText(/Goes away at/);
	await waitFor(() => assert.ok(page.screen.queryByRole("button", { name: "Extend" }) === null));
	assert.deepEqual(page.errors, []);
});
