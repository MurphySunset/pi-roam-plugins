// What the agents' tools do, once the worker's call reaches the server: make the mark, or cancel it. Both act as the
// caller (their principal, their grants where the mark lives), so nothing here is a way around a refusal.
import {
	type Ctx,
	type EpochMs,
	epochNow,
	epochPlus,
	forbidden,
	type PiRoamPrincipal,
	ThingPlace,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeAsAgents, type SessionObjects } from "@earendil-works/pi-roam/v1/worker/harness";
import { DEFAULT_HOURS, HOUR_MS, type MarkId, MarkKind } from "./contract.ts";

/** Makes the mark in `workspace` (left out: the session's own place), and reads back its end. */
export async function markedAs(
	here: SessionObjects["here"],
	workspace: WorkspaceId | undefined,
	hours: number | undefined,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<{ mark: MarkId; expiresAt: EpochMs }> {
	const mark = await makeAsAgents(here, workspace, MarkKind, { name: "Temporary", input: { hours } }, ctx);
	const life = hours ?? DEFAULT_HOURS;
	return { mark, expiresAt: epochPlus(epochNow(), life * HOUR_MS) };
}

/** Removes the mark where it lives, as the agents: its place's Move. */
export async function cancelledMark(mark: MarkId, ctx: Ctx<PiRoamPrincipal>): Promise<true> {
	const place = await ctx.get(ThingPlace, { thing: mark });
	if (place === undefined) throw forbidden(`${mark} is no mark you can reach: it is gone, or lives out of reach`);
	const at = place.workspace.value;
	await ctx.get(MarkKind.contract, { workspace: at, thing: mark });
	const move = withTicks(await ctx.get(Workspace, { workspace: at }), "move");
	if (move === undefined) throw forbidden(`you may not cancel ${mark}: your role where it lives gives no Move`);
	await move.removeThing({ thing: mark }, ctx);
	return true;
}
