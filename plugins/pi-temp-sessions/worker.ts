// The plugin's tools for a session's agents, under the mark kind's agent form
// (`mourey__temp_sessions__mark__make`, …__extend, …__cancel): mark a place temporary, move its end, or cancel the mark.
import {
	agentTool,
	defineFacet,
	EpochMs,
	int,
	lit,
	obj,
	opt,
	Workspace,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	MAKER_NOTE,
	type SessionObjects,
	thingHarness,
	thingTools,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { DEFAULT_HOURS, HOURS_MAX, MarkId, MarkKind } from "./contract.ts";
import { cancelledMark, markedAs } from "./marks.ts";

/** Where a mark's id comes from, as the tools' descriptions say it. */
const MARK_FROM = `\`mark\` from ${agentTool(Workspace.name, "things")} (its \`kind\` is \`${MarkKind.name}\`)`;

export default defineFacet((_host, self) => {
	// The kind on this worker: its things are held, and its tools installed whether or not one is in the session.
	thingHarness(self, MarkKind, () => ({}));
	thingTools(self, MarkKind, {
		description: "Temporary sessions: places that go away on their own once their hours are up.",
		tools: ({ here }) => [make(here), extend(), cancel()],
	});
});

/** …__make: marks a place temporary. */
function make(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			`Marks a place temporary: it is removed on its own once its hours are up, with everything in it. Left out, ` +
			`\`hours\` is ${DEFAULT_HOURS}. \`workspace\` left out: your own session; else ${WORKSPACE_FROM}. Answers ` +
			`\`{ mark, expiresAt }\`. ${MAKER_NOTE}`,
		parameters: obj({ workspace: opt(WorkspaceId), hours: opt(int({ min: 1, max: HOURS_MAX })) }),
		structuredOutputSchema: obj({ mark: MarkId, expiresAt: EpochMs }),
		execute: async ({ workspace, hours }, _api, context) => {
			const marked = await chord(async (ctx) => markedAs(here, workspace, hours, ctx), context);
			return answered(marked);
		},
	});
}

/** …__extend: moves a mark's end further from now. */
function extend() {
	return defineTool({
		name: "extend",
		description: `Moves the end of mark ${MARK_FROM} \`hours\` further from now. Answers \`{ expiresAt }\`.`,
		parameters: obj({ mark: MarkId, hours: int({ min: 1, max: HOURS_MAX }) }),
		structuredOutputSchema: obj({ expiresAt: EpochMs }),
		execute: async ({ mark, hours }, _api, context) => {
			const expiresAt = await chord(
				async (ctx) => (await getThingWith(MarkKind, mark, "write", ctx)).extend({ hours }, ctx),
				context,
			);
			return answered({ expiresAt });
		},
	});
}

/** …__cancel: removes the mark, so its place stays. */
function cancel() {
	return defineTool({
		name: "cancel",
		description: `Cancels mark ${MARK_FROM}: it is removed, and the place it marked stays. Answers \`{ cancelled }\`.`,
		parameters: obj({ mark: MarkId }),
		structuredOutputSchema: obj({ cancelled: lit(true) }),
		execute: async ({ mark }, _api, context) => {
			const cancelled = await chord(async (ctx) => cancelledMark(mark, ctx), context);
			return answered({ cancelled });
		},
	});
}
