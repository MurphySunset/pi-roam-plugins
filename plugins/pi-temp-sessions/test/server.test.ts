// The mark kind on the server: its row with the thing, its end moved by `extend`, the sweep taking a place whose end
// passed, and the agents' tools on the mark.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	epochNow,
	epochOf,
	type PiRoamPrincipal,
	type Reference,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Things, workspaceServer } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { DEFAULT_HOURS, HOUR_MS, MarkKind } from "../contract.ts";
import { cancelledMark, markedAs } from "../marks.ts";
import { tempSessionsPlugin } from "../plugin.ts";
import server from "../server.ts";
import { Marks } from "../store.ts";
import { pass } from "../sweep.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** Far enough that every row's end is due: the store has no "list all", so `due` with a far `before` lists them. */
const FAR = 24 * 60 * 60 * 1000;

const sessions = defineFacet((host) => workspaceServer(host, SessionWorkspace, {}));

let k: KindServer<typeof MarkKind>;
beforeEach(async () => {
	k = await kindServer({ name: tempSessionsPlugin.name, root: ROOT, server }, MarkKind, context, [
		{ name: "pi.sessions", facet: sessions },
	]);
});
afterEach(async () => {
	await k.close();
});

async function session(name: string): Promise<WorkspaceId> {
	return k.host.root(async (root) => {
		const things = await root.get(Things, {});
		const result = await things.makeWorkspace(
			{
				workspace: k.pi,
				kind: SessionWorkspace.name,
				name,
				input: {},
				by: { kind: "plugin", plugin: ids.plugin("test.maker") },
			},
			root,
		);
		return result.workspace;
	}, context);
}

/** Every row the store holds now, read as the server. */
async function rows(): Promise<readonly { mark: string; session: string; expiresAt: number }[]> {
	return k.host.root(
		async (root) => (await root.get(Marks, {})).due({ before: epochOf(epochNow() + FAR) }, root),
		context,
	);
}

/** The session's place held for its agents, as the worker gets it. */
async function here(workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<Reference<typeof Workspace>> {
	return ctx.get(Workspace, { workspace });
}

describe("a mark", () => {
	it("writes its row when it is made, 12 hours ahead by default", async () => {
		const place = await session("s1");
		const mark = await k.thingIn(place);
		const ann = await k.person("Ann");
		await k.holding(ann, place, mark, async (ref, ctx) => {
			const ends = await until(ref.expiresAt!, (value) => value !== 0, within("the end", ctx));
			assert.ok(ends >= epochNow() + (DEFAULT_HOURS - 1) * HOUR_MS, `ends at ${ends}`);
			assert.ok(ends <= epochNow() + (DEFAULT_HOURS + 1) * HOUR_MS, `ends at ${ends}`);
		});
		const [row] = await rows();
		assert.equal(row?.session, place);
	});

	it("takes a mark's hours from its input", async () => {
		const place = await session("s2");
		await k.thingIn(place, "Temporary", { hours: 3 });
		const [row] = await rows();
		assert.ok(row?.expiresAt >= epochNow() + 2 * HOUR_MS, `ends at ${row?.expiresAt}`);
		assert.ok(row?.expiresAt <= epochNow() + 4 * HOUR_MS, `ends at ${row?.expiresAt}`);
	});

	it("moves the end with extend", async () => {
		const place = await session("s3");
		const mark = await k.thingIn(place, "Temporary", { hours: 1 });
		const ann = await k.person("Ann");
		await k.holding(ann, place, mark, async (ref, ctx) => {
			const before = await until(ref.expiresAt!, (value) => value !== 0, within("the end", ctx));
			const after = await ref.extend!({ hours: 5 }, ctx);
			assert.ok(after >= before + 4 * HOUR_MS, `from ${before} to ${after}`);
			await until(ref.expiresAt!, (value) => value === after, within("the end again", ctx));
		});
	});

	it("clears its row when the thing goes", async () => {
		const place = await session("s4");
		const mark = await k.thingIn(place, "Temporary");
		assert.equal((await rows()).length, 1);
		await k.host.root(async (root) => {
			const move = withTicks(await root.get(Workspace, { workspace: place }), "move");
			assert.notEqual(move, undefined);
			await move?.removeThing({ thing: mark }, root);
		}, context);
		assert.equal((await rows()).length, 0);
	});
});

describe("the sweep", () => {
	it("refuses to mark a non-session and never deletes one even with a legacy mark row", async () => {
		const place = await k.workspace(ids.session("non-session"));
		await assert.rejects(k.thingIn(place), /Only a session/);
		const other = await session("other");
		const mark = await k.thingIn(other);
		await k.host.root(async (root) => {
			const store = await root.get(Marks, {});
			await store.put(
				{ mark, session: place, expiresAt: ids.epochMs(1), hours: 12, markedAt: ids.epochMs(1) },
				root,
			);
		}, context);
		assert.deepEqual(await pass(k.host, context), ["left"]);
		assert.equal(
			await k.host.root(
				async (root) => (await root.get(Workspace, { workspace: place })).info.value.present,
				context,
			),
			true,
		);
	});

	it("preserves both sessions when a mark is moved", async () => {
		const from = await session("origin");
		const to = await session("destination");
		const mark = await k.thingIn(from);
		await k.host.root(async (root) => {
			const move = withTicks(await root.get(Workspace, { workspace: to }), "move");
			assert.ok(move);
			await move.moveThing({ from, thing: mark }, root);
			await (await root.get(Marks, {})).setExpiry({ mark, expiresAt: ids.epochMs(1) }, root);
		}, context);
		assert.deepEqual(await pass(k.host, context), ["left"]);
		for (const place of [from, to]) {
			assert.equal(
				await k.host.root(
					async (root) => (await root.get(Workspace, { workspace: place })).info.value.present,
					context,
				),
				true,
			);
		}
	});

	it("removes the place whose end passed, and leaves the others", async () => {
		const gone = await session("s5");
		const kept = await session("s6");
		const expired = await k.thingIn(gone, "Temporary", { hours: 1 });
		await k.thingIn(kept, "Temporary", { hours: 1 });
		await k.host.root(async (root) => {
			await (await root.get(Marks, {})).setExpiry({ mark: expired, expiresAt: ids.epochMs(1) }, root);
		}, context);

		assert.deepEqual(await pass(k.host, context), ["removed"]);

		const still = await k.host.root(
			async (root) => (await root.get(Workspace, { workspace: kept })).info.value,
			context,
		);
		assert.equal(still.present, true);
		// Its mark went with the place: nothing left for the next pass.
		assert.equal((await rows()).length, 1);
	});

	it("passes again with nothing to do", async () => {
		assert.deepEqual(await pass(k.host, context), []);
	});
});

describe("what the agents' tools do", () => {
	it("marks a place, moves its end, then cancels the mark", async () => {
		const place = await session("s7");
		// Made as the server here: what the grants allow is the things layer's own check, not this plugin's.
		const made = await k.host.root(async (root) => markedAs(await here(place, root), place, 2, root), context);
		assert.ok(made.expiresAt >= epochNow() + HOUR_MS, `ends at ${made.expiresAt}`);
		const [row] = await rows();
		assert.equal(row?.session, place, "the row is the place's");

		// The mark goes away with the sweep once its hours are up.
		await k.host.root(
			async (root) => (await root.get(Marks, {})).setExpiry({ mark: made.mark, expiresAt: ids.epochMs(1) }, root),
			context,
		);
		assert.deepEqual(await pass(k.host, context), ["removed"]);

		// Canceled before its time: the place stays, and the mark's row goes with the thing.
		const kept = await session("s8");
		await k.host.root(async (root) => {
			const { mark } = await markedAs(await here(kept, root), kept, undefined, root);
			assert.equal(await cancelledMark(mark, root), true);
		}, context);
		const still = await k.host.root(
			async (root) => (await root.get(Workspace, { workspace: kept })).info.value,
			context,
		);
		assert.equal(still.present, true, "the canceled mark's place stays");
		// The mark's row went with the thing: nothing is due, and the place is untouched.
		assert.deepEqual(await pass(k.host, context), []);
		assert.equal((await rows()).length, 0);
	});
});
