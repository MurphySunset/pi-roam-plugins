// The Kwisatz connection kind: one read-only connection per team, its vault token reference and its bounded journal.

import {
	admin,
	arr,
	bool,
	editor,
	int,
	lit,
	method,
	num,
	nul,
	obj,
	oneOf,
	opt,
	participant,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { kwisatz } from "./plugin.ts";

/** The connection's one view. */
export const view = kwisatz.view("connection");

/** Destination of a connection: the default local bridge, or the explicit LAN relay (HTTPS). */
export const Mode = oneOf("cloud", "lan");

/** Gateway identifier: ASCII letters, digits and underscore, 1 to 64 characters. */
export const Identifier = str({ min: 1, max: 64, pattern: "^[A-Za-z_][A-Za-z0-9_]{0,63}$" });

/** The only error codes the bridge may answer. */
export const ErrorCode = oneOf(
	"OFFLINE",
	"BUSY",
	"TIMEOUT",
	"INVALID",
	"FORBIDDEN",
	"DB_ERROR",
	"TOO_LARGE",
	"UNAUTHORIZED",
	"INTERNAL",
);

export const Filter = obj({
	column: Identifier,
	op: oneOf("=", "!=", ">", ">=", "<", "<=", "like"),
	value: union([str({ max: 256 }), num(), bool()]),
});

export const Order = obj({ column: Identifier, direction: oneOf("asc", "desc") });

/** The fields of a query, shared by the method's schema and the agent tool's parameters. */
export const QueryFields = {
	table: Identifier,
	columns: arr(Identifier, { min: 1, max: 24 }),
	filters: opt(arr(Filter, { min: 0, max: 8 })),
	orderBy: opt(arr(Order, { min: 0, max: 2 })),
	limit: opt(int({ min: 1, max: 200 })),
};

export const Query = obj(QueryFields);

const Failure = obj({ ok: lit(false), error: ErrorCode });

/** Cells are scalars only; dates and decimals travel as strings or numbers. */
export const Cell = union([str(), num(), bool(), nul()]);

export const StatusData = obj({ connected: bool(), database: bool(), version: str() });
export const TablesData = obj({ tables: arr(str()) });
export const DescribeData = obj({ table: str(), columns: arr(str()) });
export const QueryData = obj({ columns: arr(str()), rows: arr(arr(Cell)), truncated: bool() });
export const StatusAnswer = union([obj({ ok: lit(true), data: StatusData }), Failure]);
export const TablesAnswer = union([obj({ ok: lit(true), data: TablesData }), Failure]);
export const DescribeAnswer = union([obj({ ok: lit(true), data: DescribeData }), Failure]);
export const QueryAnswer = union([obj({ ok: lit(true), data: QueryData }), Failure]);

/** A team's Kwisatz connection: read-only queries through the local bridge, its token reference and its journal. */
export const Connection = kwisatz.thing("connection", {
	version: 1,
	make: { atLeast: admin },
	state: { configured: bool(), mode: Mode, lanIp: str(), history: arr(str()) },
	methods: {
		status: method(obj({}), StatusAnswer),
		tables: method(obj({}), TablesAnswer),
		describe: method(obj({ table: Identifier }), DescribeAnswer),
		query: method(Query, QueryAnswer),
		/**
		 * Owner only: verifies the destination's own token with a status call, then atomically replaces the target
		 * (mode, LAN IP) and the new vault token reference in pi.secrets.
		 */
		configure: method(
			obj({ mode: Mode, lanIp: opt(str({ max: 15 })), token: str({ max: 512 }) }),
		),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["configured", "mode", "lanIp", "status", "tables", "describe", "query"],
			atLeast: { people: editor, agents: participant },
		},
		review: { label: messages.message("tickReview"), for: "people", gives: ["history"], atLeast: editor },
		setup: { label: messages.message("tickSetup"), gives: ["read", "configure"], atLeast: admin },
	},
});
