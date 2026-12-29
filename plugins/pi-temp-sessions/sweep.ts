// The sweep: one pass over the marks whose time is up, removing each place they mark. Server code of this plugin only:
// it acts as the server (every tick is granted there), never for a caller.
import {
	type Context,
	type Ctx,
	epochNow,
	type Host,
	type PiRoamPrincipal,
	reportError,
	ThingPlace,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Things, WorkspaceKindOf } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type MarkId, MarkKind } from "./contract.ts";
import { Marks } from "./store.ts";

/** How often the sweep looks: a minute. */
export const SWEEP_MS = 60_000;

/** How long after the start the first pass runs, once the server's objects are live. */
export const FIRST_PASS_MS = 5_000;

/** What one marked place ended as: removed, already gone, or left (no parent to act through, or no Move there). */
export type Outcome = "removed" | "gone" | "left";

/** One pass: every mark whose end passed, its place removed and its row cleared once the place is gone for good. */
export async function pass(host: Host<PiRoamPrincipal>, context: Context): Promise<readonly Outcome[]> {
	return host.root(async (root) => {
		const store = await root.get(Marks, {});
		const due = await store.due({ before: epochNow() }, root);
		const outcomes: Outcome[] = [];
		for (const row of due) {
			try {
				const outcome = await drop(row.mark, row.session, root);
				if (outcome === "gone" || outcome === "removed") await store.clear({ mark: row.mark }, root);
				outcomes.push(outcome);
			} catch (error) {
				// A failed expiry must not block other sessions' expiries. Retry it on the next pass.
				reportError(`temp-sessions: could not expire session ${row.session}`, error, context);
				outcomes.push("left");
			}
		}
		return outcomes;
	}, context);
}

/** Removes the place `session`, as the server: its parent's Move. `gone`: no such place any more. */
async function drop(mark: MarkId, session: WorkspaceId, root: Ctx<PiRoamPrincipal>): Promise<Outcome> {
	const kind = (await root.get(WorkspaceKindOf, { workspace: session })).kind.value;
	if (kind === null) return "gone";
	if (kind !== SessionWorkspace.name) return "left";
	const things = await root.get(Things, {});
	if ((await things.kindOf({ thing: mark }, root)) !== MarkKind.name) return "gone";
	const [presence] = await things.archivedOf({ workspaces: [session] }, root);
	if (presence === undefined) return "gone";
	if (presence.archived) return "left";
	const info = (await root.get(Workspace, { workspace: session })).info.value;
	if (!info.present || info.parent === null) return "left";
	const move = withTicks(await root.get(Workspace, { workspace: info.parent }), "move");
	if (move === undefined) return "left";
	// The original mark must still live in this exact session, not have been moved elsewhere or extended.
	const place = await root.get(ThingPlace, { thing: mark });
	if (place.workspace.value !== session) return "left";
	const store = await root.get(Marks, {});
	const [latest] = (await store.rows.one.page({ mark }, 1, root)).items;
	if (latest === undefined || latest.session !== session || latest.expiresAt > epochNow()) return "left";
	await move.removeWorkspace({ workspace: session }, root);
	return "removed";
}

/** Runs one pass and reports a failure, never throwing at the caller. */
export function runPass(host: Host<PiRoamPrincipal>, context: Context): void {
	pass(host, context).catch((error) => reportError("temp-sessions: a sweep pass failed", error, context));
}
