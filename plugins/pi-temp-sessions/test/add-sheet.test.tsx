// What a place's "New here" offers (`/v1/testing/page`): this plugin's mark, titled by its own translations, among the
// kinds the person may make there. A session place can't be stood in here (the stand-in renders "Not available" for
// `pi.sessions.session`), so the sheet is checked on Pi, where the kind is offered the same way; on a session the mark
// is also *recommended* first (`Recommended`, `place: SessionWorkspace`), which `recommendedAt` reads by the place's
// kind name and keeps only what `makes` offers. Run with
// `node --import @earendil-works/pi-roam/v1/testing/page --test ./test/add-sheet.test.tsx`.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { MarkKind } from "../contract.ts";
import markWeb from "../web.tsx";

const pi = ids.workspace("pi");

/** The page: what its address shows, drawn by the page host. */
function Page() {
	return <PageView current page={usePageView()} />;
}

let page: PageStandIns;

beforeEach(async () => {
	page = await pageStandIns(
		{
			tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root", makes: [MarkKind.name] },
			// The kind as the server registers it, so the sheet can title and offer it.
			kinds: [MarkKind],
			builtIns: ["things"],
			facets: [{ name: "mourey.temp-sessions", facet: markWeb }],
			address: `/w/${pi}/settings`,
		},
		context,
	);
	page.render(<Page />);
});

afterEach(() => page.close(context));

it("offers the mark among what a place makes", async () => {
	await page.user.click(await page.screen.findByRole("button", { name: "New here" }));
	// The sheet's section for a place's things, and the mark's title as this plugin's translations give it.
	await page.screen.findByText("New in Global");
	await page.screen.findByText("Temporary session");
	assert.deepEqual(page.errors, []);
});
