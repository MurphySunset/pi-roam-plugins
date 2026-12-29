// The plugin on the server: the mark kind (its row written when it is made, cleared when it goes), the marks' store,
// and the sweep. The sweep is a native of a host-lifetime object, so a reload of this plugin or the server's close
// stops its timer, and its successor's sweep starts only after that close (Chord §§13, 21).
import { contribute, defineFacet, epochNow, epochPlus, forbidden } from "@earendil-works/pi-roam/v1";
import { ServerRuntime, thingServer, WorkspaceKindOf } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DEFAULT_HOURS, HOUR_MS, MarkKind } from "./contract.ts";
import { tempSessionsPlugin } from "./plugin.ts";
import { Marks, serveStore } from "./store.ts";
import { FIRST_PASS_MS, runPass, SWEEP_MS } from "./sweep.ts";

export default defineFacet((host) => {
	serveStore(host);

	thingServer(host, MarkKind, {
		implement: ({ thing, self }) => {
			const store = self.get(Marks, {});
			const read = () => self.liveQuery(store.rows.one, { mark: thing }, { first: 1 });
			let row: ReturnType<typeof read> | undefined;
			const theRow = () => {
				row ??= read();
				return row;
			};
			return {
				expiresAt: () => self.derive([theRow()], ([{ rows }]) => rows[0]?.expiresAt ?? epochNow()),
				markedAt: () => self.derive([theRow()], ([{ rows }]) => rows[0]?.markedAt ?? epochNow()),
				hours: () => self.derive([theRow()], ([{ rows }]) => rows[0]?.hours ?? DEFAULT_HOURS),
				extend: async ({ hours }, ctx) => {
					const expiresAt = epochPlus(epochNow(), hours * HOUR_MS);
					await store.setExpiry({ mark: thing, expiresAt }, ctx);
					return expiresAt;
				},
			};
		},
		/** A new mark's row, before the commit that makes it: a throw makes nothing. */
		making: async ({ thing, workspace, input }, ctx) => {
			const kind = (await ctx.get(WorkspaceKindOf, { workspace })).kind.value;
			// A starter mark is prepared before its new session's workspace line exists.
			if (kind !== null && kind !== SessionWorkspace.name) {
				throw forbidden("Only a session can be marked temporary.");
			}
			const hours = input.hours ?? DEFAULT_HOURS;
			const markedAt = epochNow();
			await (await ctx.get(Marks, {})).put(
				{ mark: thing, session: workspace, expiresAt: epochPlus(markedAt, hours * HOUR_MS), markedAt, hours },
				ctx,
			);
		},
		/** Its row goes with it. The things layer may run this again: `clear` is safe to repeat. */
		deleted: async (thing, ctx) => {
			await (await ctx.get(Marks, {})).clear({ mark: thing }, ctx);
		},
	});

	// The sweep: one pass every minute, and one soon after the start, for what ended while the Pi was off.
	contribute(host, tempSessionsPlugin.id("sweep"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.open(
			async (context) => {
				const look = () => {
					const value = runtime.value;
					if (value !== undefined) runPass(value.host, context);
				};
				const first = setTimeout(look, FIRST_PASS_MS);
				const timer = setInterval(look, SWEEP_MS);
				return () => {
					clearTimeout(first);
					clearInterval(timer);
				};
			},
			(stop) => stop(),
		);
	});
});
