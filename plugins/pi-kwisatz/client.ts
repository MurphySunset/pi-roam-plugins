// Pure HTTP client for the local Kwisatz bridge: fixed URL, bearer token, one request at a time, no retry, no SQL.
// No Pi import here: the client and its tests run on their own (`npm run test:client`).

/** Fixed local endpoint of the Kwisatz bridge (the gateway's only HTTP listener). */
export const GATEWAY_URL = "http://127.0.0.1:17841/rpc";
/** Fixed HTTPS port of the bridge's optional LAN listener. */
export const GATEWAY_LAN_PORT = 17842;
/** Plugin-side timeout: the gateway's own is 12 s, the ODBC driver's 8 s. */
export const GATEWAY_TIMEOUT_MS = 15_000;
/** Largest accepted request body, UTF-8 bytes. */
export const MAX_REQUEST_BYTES = 16 * 1024;
/** Largest read response body, UTF-8 bytes. */
export const MAX_RESPONSE_BYTES = 512 * 1024;

export type ErrorCode =
	| "OFFLINE"
	| "BUSY"
	| "TIMEOUT"
	| "INVALID"
	| "FORBIDDEN"
	| "DB_ERROR"
	| "TOO_LARGE"
	| "UNAUTHORIZED"
	| "INTERNAL";

export type Failure = { readonly ok: false; readonly error: ErrorCode };
export type Success<T> = { readonly ok: true; readonly data: T };
export type Answer<T> = Success<T> | Failure;

export type Cell = string | number | boolean | null;
export type StatusData = { readonly connected: boolean; readonly database: boolean; readonly version: string };
export type TablesData = { readonly tables: string[] };
export type DescribeData = { readonly table: string; readonly columns: string[] };
export type QueryData = { readonly columns: string[]; readonly rows: Cell[][]; readonly truncated: boolean };

export type StatusAnswer = Answer<StatusData>;
export type TablesAnswer = Answer<TablesData>;
export type DescribeAnswer = Answer<DescribeData>;
export type QueryAnswer = Answer<QueryData>;

export type FilterInput = {
	readonly column: string;
	readonly op: "=" | "!=" | ">" | ">=" | "<" | "<=" | "like";
	readonly value: string | number | boolean;
};
export type OrderInput = { readonly column: string; readonly direction: "asc" | "desc" };
export type QueryInput = {
	readonly table: string;
	readonly columns: readonly string[];
	readonly filters?: readonly FilterInput[];
	readonly orderBy?: readonly OrderInput[];
	readonly limit?: number;
};

/** What `fetch` looks like (the global one by default, a mock in tests). */
export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/** Options of a gateway client: `lanIp` selects the optional LAN relay, omitted is the default local one. */
export type GatewayClientOptions = {
	readonly fetch?: FetchLike;
	readonly timeoutMs?: number;
	readonly lanIp?: string;
};

export type GatewayClient = {
	status(token: string): Promise<StatusAnswer>;
	tables(token: string): Promise<TablesAnswer>;
	describe(token: string, table: unknown): Promise<DescribeAnswer>;
	query(token: string, input: unknown): Promise<QueryAnswer>;
};

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const FILTER_OPS = new Set(["=", "!=", ">", ">=", "<", "<=", "like"]);
const ERROR_CODES = new Set<ErrorCode>([
	"OFFLINE",
	"BUSY",
	"TIMEOUT",
	"INVALID",
	"FORBIDDEN",
	"DB_ERROR",
	"TOO_LARGE",
	"UNAUTHORIZED",
	"INTERNAL",
]);
const QUERY_KEYS = new Set(["table", "columns", "filters", "orderBy", "limit"]);

function isErrorCode(value: unknown): value is ErrorCode {
	return typeof value === "string" && ERROR_CODES.has(value as ErrorCode);
}

function isFilterOp(value: unknown): value is FilterInput["op"] {
	return typeof value === "string" && FILTER_OPS.has(value);
}

function isCell(value: unknown): value is Cell {
	return (
		typeof value === "string" ||
		(typeof value === "number" && Number.isFinite(value)) ||
		typeof value === "boolean" ||
		value === null
	);
}

type QueryRequest = {
	readonly op: "query";
	readonly table: string;
	readonly columns: string[];
	readonly filters?: FilterInput[];
	readonly orderBy?: OrderInput[];
	readonly limit: number;
};

function failure(error: ErrorCode): Failure {
	return { ok: false, error };
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isIdentifier(value: unknown): value is string {
	return typeof value === "string" && IDENTIFIER.test(value);
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
	const own = Object.keys(value);
	return own.length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

/** Whether `value` is a canonical dotted-quad IPv4 address in an RFC1918 range (no leading zeros). */
export function isPrivateIPv4(value: unknown): value is string {
	if (typeof value !== "string") return false;
	const parts = value.split(".");
	if (parts.length !== 4) return false;
	const octets: number[] = [];
	for (const part of parts) {
		if (!/^(?:0|[1-9][0-9]{0,2})$/.test(part)) return false;
		const octet = Number(part);
		if (octet > 255) return false;
		octets.push(octet);
	}
	const [first, second] = octets;
	if (first === 10) return true;
	if (first === 172 && second >= 16 && second <= 31) return true;
	return first === 192 && second === 168;
}

/**
 * The exact LAN URL of the bridge: HTTPS to one explicit RFC1918 IPv4 address, port 17842, path `/rpc/`. No other
 * form (no host name, no path, no query, no redirection, no TLS exception) is ever accepted.
 */
export function lanGatewayUrl(ip: string): string {
	if (!isPrivateIPv4(ip)) throw new RangeError("LAN IP must be a canonical RFC1918 IPv4 address");
	return `https://${ip}:${GATEWAY_LAN_PORT}/rpc/`;
}

function isTimeout(error: unknown): boolean {
	if (typeof error !== "object" || error === null || !("name" in error)) return false;
	return error.name === "TimeoutError" || error.name === "AbortError";
}

function statusError(status: number): ErrorCode {
	if (status === 400) return "INVALID";
	if (status === 401) return "UNAUTHORIZED";
	if (status === 403) return "FORBIDDEN";
	if (status === 408 || status === 504) return "TIMEOUT";
	if (status === 413) return "TOO_LARGE";
	if (status === 429) return "BUSY";
	return "INTERNAL";
}

/** Parses the query fields into the exact gateway body, or `undefined` when a limit is broken. */
function parseQuery(input: unknown): QueryRequest | undefined {
	if (!isRecord(input)) return undefined;
	if (!Object.keys(input).every((key) => QUERY_KEYS.has(key))) return undefined;
	if (!isIdentifier(input.table)) return undefined;
	if (
		!Array.isArray(input.columns) ||
		input.columns.length < 1 ||
		input.columns.length > 24 ||
		!input.columns.every(isIdentifier)
	)
		return undefined;
	let filters: FilterInput[] | undefined;
	if (input.filters !== undefined) {
		if (!Array.isArray(input.filters) || input.filters.length > 8) return undefined;
		filters = [];
		for (const filter of input.filters) {
			if (!isRecord(filter) || !hasExactKeys(filter, ["column", "op", "value"])) return undefined;
			if (!isIdentifier(filter.column) || !isFilterOp(filter.op)) return undefined;
			const value = filter.value;
			const valid =
				(typeof value === "string" && value.length <= 256) ||
				(typeof value === "number" && Number.isFinite(value)) ||
				typeof value === "boolean";
			if (!valid) return undefined;
			filters.push({ column: filter.column, op: filter.op, value });
		}
	}
	let orderBy: OrderInput[] | undefined;
	if (input.orderBy !== undefined) {
		if (!Array.isArray(input.orderBy) || input.orderBy.length > 2) return undefined;
		orderBy = [];
		for (const order of input.orderBy) {
			if (!isRecord(order) || !hasExactKeys(order, ["column", "direction"])) return undefined;
			if (!isIdentifier(order.column) || (order.direction !== "asc" && order.direction !== "desc")) return undefined;
			orderBy.push({ column: order.column, direction: order.direction });
		}
	}
	let limit = 50;
	if (input.limit !== undefined) {
		if (typeof input.limit !== "number" || !Number.isInteger(input.limit) || input.limit < 1 || input.limit > 200)
			return undefined;
		limit = input.limit;
	}
	return {
		op: "query",
		table: input.table,
		columns: [...input.columns],
		...(filters !== undefined ? { filters } : {}),
		...(orderBy !== undefined ? { orderBy } : {}),
		limit,
	};
}

function decodeError(payload: Record<string, unknown>): Failure | undefined {
	if (payload.ok !== false || !hasExactKeys(payload, ["ok", "error"])) return undefined;
	if (!isErrorCode(payload.error)) return undefined;
	return failure(payload.error);
}

function decodeStatus(data: unknown): StatusAnswer | undefined {
	if (!isRecord(data) || !hasExactKeys(data, ["connected", "database", "version"])) return undefined;
	if (typeof data.connected !== "boolean" || typeof data.database !== "boolean") return undefined;
	if (typeof data.version !== "string" || data.version.length > 64) return undefined;
	return { ok: true, data: { connected: data.connected, database: data.database, version: data.version } };
}

function decodeTables(data: unknown): TablesAnswer | undefined {
	if (!isRecord(data) || !hasExactKeys(data, ["tables"])) return undefined;
	if (!Array.isArray(data.tables) || !data.tables.every(isIdentifier)) return undefined;
	return { ok: true, data: { tables: [...data.tables] } };
}

function decodeDescribe(data: unknown, table: string): DescribeAnswer | undefined {
	if (!isRecord(data) || !hasExactKeys(data, ["table", "columns"])) return undefined;
	if (data.table !== table || !Array.isArray(data.columns) || !data.columns.every(isIdentifier)) return undefined;
	return { ok: true, data: { table, columns: [...data.columns] } };
}

function decodeQuery(data: unknown, columns: readonly string[], limit: number): QueryAnswer | undefined {
	if (!isRecord(data) || !hasExactKeys(data, ["columns", "rows", "truncated"])) return undefined;
	if (!Array.isArray(data.columns) || data.columns.length !== columns.length) return undefined;
	if (!data.columns.every((column, index) => column === columns[index])) return undefined;
	if (typeof data.truncated !== "boolean" || !Array.isArray(data.rows) || data.rows.length > limit) return undefined;
	const rows: Cell[][] = [];
	for (const row of data.rows) {
		if (!Array.isArray(row) || row.length !== columns.length) return undefined;
		const cells: Cell[] = [];
		for (const cell of row) {
			if (!isCell(cell)) return undefined;
			cells.push(cell);
		}
		rows.push(cells);
	}
	return { ok: true, data: { columns: [...columns], rows, truncated: data.truncated } };
}

/** Reads a response body up to `max` UTF-8 bytes; `undefined` once it grows past. */
async function readBounded(response: Response, max: number): Promise<string | undefined> {
	if (response.body === null) return "";
	const reader = response.body.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			total += value.byteLength;
			if (total > max) {
				await reader.cancel().catch(() => {});
				return undefined;
			}
			chunks.push(value);
		}
	} finally {
		reader.releaseLock();
	}
	const merged = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		merged.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return new TextDecoder("utf-8").decode(merged);
}

/**
 * Makes a gateway client: one POST at a time (another call answers BUSY), fixed URL (default local, or the LAN relay
 * with `lanIp`), no redirects, no retry, bounded request and response, errors only as allowed codes (never upstream
 * text), standard TLS verification.
 */
export function createGatewayClient(options: GatewayClientOptions = {}): GatewayClient {
	const request = options.fetch ?? ((input, init) => fetch(input, init));
	const timeoutMs = options.timeoutMs ?? GATEWAY_TIMEOUT_MS;
	const url = options.lanIp === undefined ? GATEWAY_URL : lanGatewayUrl(options.lanIp);
	let busy = false;

	async function send<T>(
		token: string,
		body: string,
		decode: (data: unknown) => Answer<T> | undefined,
	): Promise<Answer<T>> {
		if (new TextEncoder().encode(body).byteLength > MAX_REQUEST_BYTES) return failure("TOO_LARGE");
		if (busy) return failure("BUSY");
		busy = true;
		try {
			let response: Response;
			try {
				response = await request(url, {
					method: "POST",
					redirect: "error",
					headers: {
						Authorization: `Bearer ${token}`,
						"Content-Type": "application/json",
					},
					body,
					signal: AbortSignal.timeout(timeoutMs),
				});
			} catch (error) {
				return failure(isTimeout(error) ? "TIMEOUT" : "OFFLINE");
			}
			let text: string | undefined;
			try {
				text = await readBounded(response, MAX_RESPONSE_BYTES);
			} catch (error) {
				return failure(isTimeout(error) ? "TIMEOUT" : "OFFLINE");
			}
			if (text === undefined) return failure("TOO_LARGE");
			let payload: unknown;
			try {
				payload = JSON.parse(text);
			} catch {
				payload = undefined;
			}
			if (isRecord(payload)) {
				const knownError = decodeError(payload);
				if (knownError !== undefined) return knownError;
				if (response.ok && payload.ok === true && hasExactKeys(payload, ["ok", "data"])) {
					const decoded = decode(payload.data);
					if (decoded !== undefined) return decoded;
					return failure("INTERNAL");
				}
			}
			return failure(response.ok ? "INTERNAL" : statusError(response.status));
		} finally {
			busy = false;
		}
	}

	return {
		status: async (token) => send(token, JSON.stringify({ op: "status" }), decodeStatus),
		tables: async (token) => send(token, JSON.stringify({ op: "tables" }), decodeTables),
		describe: async (token, table) => {
			if (!isIdentifier(table)) return failure("INVALID");
			return send(token, JSON.stringify({ op: "describe", table }), (data) => decodeDescribe(data, table));
		},
		query: async (token, input) => {
			const query = parseQuery(input);
			if (query === undefined) return failure("INVALID");
			return send(token, JSON.stringify(query), (data) => decodeQuery(data, query.columns, query.limit));
		},
	};
}
