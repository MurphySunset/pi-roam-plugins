// The marks' rows: one per mark, keyed by its thing's id, so the sweep reads every marked place across the whole Pi and
// the things layer's hooks write and clear them with the thing. Server code of this plugin only: it checks no caller.
import {
	arr,
	EpochMs,
	eq,
	type FacetHost,
	int,
	lte,
	method,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	str,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { MarkId } from "./contract.ts";
import { tempSessionsPlugin } from "./plugin.ts";

/** Every mark's row, its queries and every write: the sweep's source and the kind's data. */
export const Marks = tempSessionsPlugin.local("marks", {
	version: 1,
	params: {},
	members: {
		/** Mark `mark`'s row as readers get it. */
		rows: queries(obj({ session: str(), expiresAt: EpochMs, markedAt: EpochMs, hours: int() }), {
			one: obj({ mark: MarkId }),
		}),
		/** Writes `mark`'s row (its whole row, replaced). */
		put: method(obj({ mark: MarkId, session: WorkspaceId, expiresAt: EpochMs, markedAt: EpochMs, hours: int() })),
		/** Moves `mark`'s end to `expiresAt`. */
		setExpiry: method(obj({ mark: MarkId, expiresAt: EpochMs })),
		/** Removes `mark`'s row. Safe to repeat. */
		clear: method(obj({ mark: MarkId })),
		/** Every row whose end is at or before `before`. */
		due: method(obj({ before: EpochMs }), arr(obj({ mark: MarkId, session: WorkspaceId, expiresAt: EpochMs }))),
	},
});

/** One row per mark, keyed by the mark's thing. */
const Rows = tempSessionsPlugin.table("rows", {
	version: 1,
	columns: { mark: MarkId, session: WorkspaceId, expiresAt: EpochMs, markedAt: EpochMs, hours: int() },
	key: ["mark"],
});

/** Serves `Marks` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Marks, (_params, self) => {
		const rows = self.table(Rows);
		return {
			rows: self.queries(
				rows,
				{
					map: ({ session, expiresAt, markedAt, hours }) => ({ session, expiresAt, markedAt, hours }),
					reads: ["session", "expiresAt", "markedAt", "hours"],
				},
				// The key: typed by its column, so only a MarkId passes.
				{ one: ({ mark }: { mark: MarkId }) => query(Rows).where((row) => eq(row.mark, mark)) },
			),
			put: ({ mark, session, expiresAt, markedAt, hours }, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, { mark, session, expiresAt, markedAt, hours });
					return null;
				}, ctx),
			setExpiry: ({ mark, expiresAt }, ctx) =>
				self.tx(async (tx) => {
					tx.update(rows, { mark }, { expiresAt });
					return null;
				}, ctx),
			clear: ({ mark }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(rows, { mark });
					return null;
				}, ctx),
			due: ({ before }, ctx) =>
				self.tx(async (tx) => {
					const due = [];
					for await (const row of tx.rows(
						rows,
						query(Rows).where((r) => lte(r.expiresAt, before)),
					)) {
						due.push({ mark: row.mark, session: row.session, expiresAt: row.expiresAt });
					}
					return due;
				}, ctx),
		};
	});
}
