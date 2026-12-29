// The OpenAI provider's search mode: hosted web_search through the OpenAI Responses API — the route a
// "Sign in with ChatGPT" OpenAI provider (and an OpenAI API key) reaches at api.openai.com — and the
// page navigation built on top of it (open, click, find), fetched by the plugin itself.
// The OpenAI Codex provider uses the Codex search route instead (search.ts).
import type { Context } from "@earendil-works/pi-roam/v1";
import { fetchCodexTool } from "./codex-http/http.ts";
import { fetchPage, PageFetchError, type Page } from "./page-fetch.ts";
import { WEB_SEARCH_MAX_RESPONSE_BYTES } from "./request.ts";

/** What an OpenAI provider signs for `hostedSearch`: its token, headers and endpoint. */
export type HostedSearchAuth = {
	readonly token: string;
	readonly headers: Readonly<Record<string, string>>;
	readonly responsesUrl: string;
	readonly model: string;
};

export type HostedSource = { readonly url: string; readonly title: string };

type SearchQuery = {
	readonly q: string;
	readonly recency?: number | undefined;
	readonly domains?: readonly string[] | undefined;
};

const MAX_QUERIES = 5;
const MAX_SOURCES = 20;

function readQueries(params: Record<string, unknown>): SearchQuery[] {
	const batch = params["search_query"];
	if (!Array.isArray(batch)) return [];
	const queries: SearchQuery[] = [];
	for (const item of batch) {
		if (!item || typeof item !== "object") continue;
		const row = item as Record<string, unknown>;
		if (typeof row["q"] !== "string" || !row["q"].trim()) continue;
		queries.push({
			q: row["q"].trim().slice(0, 4000),
			...(typeof row["recency"] === "number" && Number.isFinite(row["recency"])
				? { recency: row["recency"] }
				: {}),
			...(Array.isArray(row["domains"])
				? {
						domains: row["domains"].filter(
							(value): value is string => typeof value === "string",
						),
					}
				: {}),
		});
	}
	return queries.slice(0, MAX_QUERIES);
}

/** Which domains the hosted web search may use: allowed and excluded (a leading "-"). */
function domainFilter(domains: readonly string[] | undefined) {
	if (!domains?.length) return undefined;
	const allowed: string[] = [];
	const blocked: string[] = [];
	for (const raw of domains) {
		const value = raw.trim().toLowerCase();
		if (!value) continue;
		const excluded = value.startsWith("-");
		const domain = (excluded ? value.slice(1) : value).replace(/^https?:\/\//, "");
		if (!domain || !/^[a-z0-9.-]+$/.test(domain)) continue;
		const target = excluded ? blocked : allowed;
		if (!target.includes(domain) && target.length < 100) target.push(domain);
	}
	if (!allowed.length && !blocked.length) return undefined;
	return {
		...(allowed.length ? { allowed_domains: allowed } : {}),
		...(blocked.length ? { blocked_domains: blocked } : {}),
	};
}

function instructionsFor(
	query: SearchQuery,
	responseLength: "short" | "medium" | "long" | undefined,
): string {
	const lines = [
		"Search the web and answer from the results found.",
		"Write a concise answer in plain Markdown, grounded only in those results; do not invent links, the sources are listed separately.",
	];
	const labels: Record<string, string> = {
		day: "past 24 hours",
		week: "past week",
		month: "past month",
		year: "past year",
	};
	if (query.recency !== undefined) {
		const key = query.recency <= 1 ? "day" : query.recency <= 7 ? "week" : query.recency <= 31 ? "month" : "year";
		lines.push(`Prefer sources from the ${labels[key] ?? `past ${query.recency} days`}.`);
	}
	const filters = domainFilter(query.domains);
	if (filters && "allowed_domains" in filters)
		lines.push(`Only use sources from: ${(filters as { allowed_domains: string[] }).allowed_domains.join(", ")}.`);
	if (responseLength === "short") lines.push("Keep the answer to a few sentences.");
	if (responseLength === "long") lines.push("Give a detailed answer.");
	return lines.join(" ");
}

function requestBody(
	query: SearchQuery,
	auth: HostedSearchAuth,
	responseLength: "short" | "medium" | "long" | undefined,
	contextSize: "low" | "medium" | "high" | undefined,
): Record<string, unknown> {
	const filters = domainFilter(query.domains);
	return {
		model: auth.model,
		instructions: instructionsFor(query, responseLength),
		input: [
			{
				role: "user",
				content: [{ type: "input_text", text: query.q }],
			},
		],
		tools: [
			{
				type: "web_search",
				...(filters ? { filters } : {}),
				...(contextSize ? { search_context_size: contextSize } : {}),
			},
		],
		include: ["web_search_call.action.sources"],
		store: false,
		stream: true,
		tool_choice: "required",
		parallel_tool_calls: true,
	};
}

function requestHeaders(auth: HostedSearchAuth): Headers {
	const headers = new Headers();
	headers.set("Authorization", "Bearer " + auth.token);
	headers.set("Content-Type", "application/json");
	headers.set("Accept", "text/event-stream");
	// The Responses API's own beta header, as the OpenAI provider's request path sends it.
	headers.set("OpenAI-Beta", "responses=experimental");
	for (const [name, value] of Object.entries(auth.headers)) headers.set(name, value);
	return headers;
}

type ParsedHosted = { answer: string; sources: HostedSource[]; searched: boolean };

/** A source URL without the OpenAI attribution parameter the Responses API adds. */
function cleanUrl(raw: string): string | undefined {
	const url = URL.parse(raw);
	if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password)
		return undefined;
	if (url.searchParams.get("utm_source") === "openai")
		url.searchParams.delete("utm_source");
	if (url.href.length > 2048) return undefined;
	return url.href;
}

function addSource(sources: Map<string, HostedSource>, row: unknown): void {
	if (!row || typeof row !== "object") return;
	const item = row as { url?: unknown; title?: unknown };
	if (typeof item.url !== "string") return;
	const url = cleanUrl(item.url);
	if (!url) return;
	const title =
		typeof item.title === "string" ? item.title.trim().slice(0, 160) : "";
	const known = sources.get(url);
	if (known) {
		if (title && !known.title) sources.set(url, { url, title });
		return;
	}
	if (sources.size >= MAX_SOURCES) return;
	sources.set(url, { url, title });
}

/** The answer text and its sources from the Responses API's streamed events (or plain JSON body). */
function parseHostedResponse(text: string): ParsedHosted {
	const trimmed = text.trim();
	const items: unknown[] = [];
	const sources = new Map<string, HostedSource>();
	let completedOutput: unknown[] | undefined;
	let searched = false;
	let streamError: string | undefined;

	const readItem = (row: unknown) => {
		if (!row || typeof row !== "object") return;
		const entry = row as {
			type?: unknown;
			status?: unknown;
			action?: { sources?: unknown };
			content?: unknown;
		};
		if (entry.type === "web_search_call") {
			if (entry.status === "completed") searched = true;
			if (Array.isArray(entry.action?.sources))
				for (const source of entry.action.sources) addSource(sources, source);
		}
		if (Array.isArray(entry.content))
			for (const part of entry.content) {
				if (!part || typeof part !== "object") continue;
				const annotations = (part as { annotations?: unknown }).annotations;
				if (!Array.isArray(annotations)) continue;
				for (const annotation of annotations) {
					const candidate = annotation as { type?: unknown } | null;
					if (candidate?.type === "url_citation") addSource(sources, annotation);
				}
			}
	};

	if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
		let parsed: unknown;
		try {
			parsed = JSON.parse(trimmed);
		} catch {
			throw new Error("OpenAI web search returned invalid JSON. Try again.");
		}
		const payload = Array.isArray(parsed)
			? { output: parsed }
			: parsed && typeof parsed === "object"
				? (parsed as Record<string, unknown>)
				: {};
		const error = payload["error"];
		if (error && typeof error === "object") {
			const message = (error as { message?: unknown }).message;
			throw new Error(
				"OpenAI web search refused the request: " +
					(typeof message === "string" && message.trim()
						? message.trim().slice(0, 300)
						: "unknown error"),
			);
		}
		completedOutput = Array.isArray(payload["output"]) ? payload["output"] : [];
	} else {
		for (const frame of text.split(/\r?\n\r?\n/)) {
			const data = frame
				.split(/\r?\n/)
				.filter((line) => line.startsWith("data:"))
				.map((line) => line.slice(5).trimStart())
				.join("\n");
			if (!data || data === "[DONE]") continue;
			let event: Record<string, unknown>;
			try {
				event = JSON.parse(data) as Record<string, unknown>;
			} catch {
				continue;
			}
			const type = typeof event["type"] === "string" ? event["type"] : "";
			if (type === "error") {
				const error = event["error"];
				const message =
					error && typeof error === "object"
						? (error as { message?: unknown }).message
						: event["message"];
				streamError ??=
					typeof message === "string" && message.trim()
						? message.trim().slice(0, 300)
						: "the response stream failed";
			}
			if (type.startsWith("response.web_search_call")) searched = true;
			if (type === "response.output_item.done") {
				items.push(event["item"]);
				readItem(event["item"]);
			}
			if (
				type === "response.completed" ||
				type === "response.done" ||
				type === "response.incomplete" ||
				type === "response.failed"
			) {
				const response = event["response"];
				if (response && typeof response === "object") {
					const output = (response as { output?: unknown }).output;
					if (Array.isArray(output) && output.length > 0) completedOutput = output;
					const error = (response as { error?: unknown }).error;
					if (error && typeof error === "object") {
						const message = (error as { message?: unknown }).message;
						streamError ??=
							typeof message === "string" && message.trim()
								? message.trim().slice(0, 300)
								: "the response failed";
					}
				}
				if (type === "response.failed")
					streamError ??= "the response failed";
			}
		}
	}
	if (streamError) throw new Error("OpenAI web search failed: " + streamError);
	const output = completedOutput ?? items;
	let answer = "";
	for (const row of output) {
		if (!row || typeof row !== "object") continue;
		readItem(row);
		const entry = row as { type?: unknown; content?: unknown };
		if (entry.type !== "message" || !Array.isArray(entry.content)) continue;
		for (const part of entry.content) {
			if (!part || typeof part !== "object") continue;
			const { type, text, refusal } = part as {
				type?: unknown;
				text?: unknown;
				refusal?: unknown;
			};
			if (type === "output_text" && typeof text === "string")
				answer +=
					(answer ? "\n" : "") +
					text
						.trim()
						.replaceAll("?utm_source=openai", "")
						.replaceAll("&utm_source=openai", "");
			if (type === "refusal" && typeof refusal === "string")
				throw new Error(
					"OpenAI web search refused: " + refusal.trim().slice(0, 300),
				);
		}
	}
	return { answer: answer.trim(), sources: [...sources.values()], searched };
}

function linkFor(source: HostedSource): string {
	let label = source.title || source.url;
	label = label.replace(/[\[\]]/g, " ").replace(/\s+/g, " ").trim() || source.url;
	return `[${label.slice(0, 120)}](${source.url})`;
}

// --- Opening pages -----------------------------------------------------------
// Page fetching runs in the plugin, so navigation works without the Codex route: fetched pages are
// cached in the worker (most recent first) and rendered as numbered lines plus their links, the way
// open, click and find address them.

const PAGE_CACHE_LIMIT = 16;
const PAGE_CACHE = new Map<string, Page>();
const OPEN_MAX_LINES = 120;
const OPEN_MAX_CHARS = 14_000;
const OPEN_LINKS_LISTED = 40;
const FIND_MAX_MATCHES = 40;

function normalizeUrl(raw: string): string {
	try {
		return new URL(raw.trim()).href;
	} catch {
		return raw.trim();
	}
}

function cachePage(requested: string, page: Page): void {
	for (const key of [requested, page.finalUrl, page.url]) {
		PAGE_CACHE.delete(key);
		PAGE_CACHE.set(key, page);
	}
	while (PAGE_CACHE.size > PAGE_CACHE_LIMIT) {
		const oldest = PAGE_CACHE.keys().next().value;
		if (oldest === undefined) break;
		PAGE_CACHE.delete(oldest);
	}
}

async function getPage(raw: string, signal?: AbortSignal): Promise<Page> {
	const key = normalizeUrl(raw);
	const cached = PAGE_CACHE.get(key);
	if (cached) {
		PAGE_CACHE.delete(key);
		PAGE_CACHE.set(key, cached);
		return cached;
	}
	const page = await fetchPage(key, signal);
	cachePage(key, page);
	return page;
}

function renderPage(page: Page, lineno?: number): string {
	if (page.lines.length === 0)
		return `# ${page.title || page.finalUrl}\nURL: ${page.finalUrl}\nThe page has no readable text.`;
	const total = page.lines.length;
	const start = Math.max(
		1,
		Math.min(
			lineno !== undefined && Number.isFinite(lineno) ? Math.floor(lineno) : 1,
			total,
		),
	);
	const out: string[] = [`# ${page.title || page.finalUrl}`, `URL: ${page.finalUrl}`];
	const body: string[] = [];
	let chars = 0;
	let end = start - 1;
	for (let i = start; i <= total && body.length < OPEN_MAX_LINES; i++) {
		const line = `${i}: ${page.lines[i - 1] ?? ""}`;
		if (chars + line.length > OPEN_MAX_CHARS && body.length > 0) break;
		body.push(line);
		chars += line.length + 1;
		end = i;
	}
	out.push(`Lines ${start}–${end} of ${total}:`, ...body);
	if (end < total)
		out.push(`(${total - end} more lines; open with lineno ${end + 1} to read on)`);
	if (page.links.length > 0) {
		out.push(
			`Links (click with ref_id ${page.finalUrl} and id):`,
			...page.links
				.slice(0, OPEN_LINKS_LISTED)
				.map((link) => `[${link.id}] ${link.text || "(no text)"} — ${link.url}`),
		);
		if (page.links.length > OPEN_LINKS_LISTED)
			out.push(`(${page.links.length - OPEN_LINKS_LISTED} more links)`);
	}
	return out.join("\n");
}

function findInPage(page: Page, pattern: string): string {
	const needle = pattern.toLowerCase();
	const matches: string[] = [];
	let more = false;
	for (let i = 0; i < page.lines.length; i++) {
		const line = page.lines[i] ?? "";
		if (!line.toLowerCase().includes(needle)) continue;
		if (matches.length >= FIND_MAX_MATCHES) {
			more = true;
			break;
		}
		matches.push(`${i + 1}: ${line.length > 400 ? line.slice(0, 399) + "…" : line}`);
	}
	if (matches.length === 0)
		return `No match for "${pattern}" in ${page.finalUrl} (${page.lines.length} lines searched).`;
	return (
		`Matches for "${pattern}" in ${page.finalUrl}:\n` +
		matches.join("\n") +
		(more ? `\n(more matches than shown; narrow the pattern)` : "")
	);
}

function pageErrorText(url: string, error: unknown): string {
	const why =
		error instanceof PageFetchError
			? error.message
			: error instanceof Error && error.name === "TimeoutError"
				? "the page took too long to answer"
				: "the page could not be read";
	const hint = why === "not a valid address" ? " (give the page's URL)" : "";
	return `Could not open ${url}: ${why}${hint}.`;
}

function readText(value: unknown): string | undefined {
	return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function objects(value: unknown): Record<string, unknown>[] {
	return Array.isArray(value)
		? value.filter(
				(item): item is Record<string, unknown> =>
					!!item && typeof item === "object" && !Array.isArray(item),
			)
		: [];
}

/**
 * Runs the tool's commands through an OpenAI provider: hosted web_search for each search_query, and
 * page navigation on the result URLs — open (page text with numbered lines and links), click (a
 * numbered link of a page) and find (text in a page). Answers the same shape as the Codex route: the
 * output text and the search sources.
 */
export async function hostedSearch(
	params: Record<string, unknown>,
	auth: HostedSearchAuth,
	context: Context,
): Promise<{
	text: string;
	details: {
		output_text: string;
		search_results: { type: "text_result"; url: string; title: string }[];
	};
}> {
	if (objects(params["image_query"]).length > 0)
		throw new Error(
			"image_query needs an OpenAI Codex provider: an OpenAI provider runs hosted web search and page navigation only. Add an OpenAI Codex provider in Settings, or use search_query.",
		);
	const queries = readQueries(params);
	const opens = objects(params["open"]);
	const clicks = objects(params["click"]);
	const finds = objects(params["find"]);
	if (!queries.length && !opens.length && !clicks.length && !finds.length)
		throw new Error("No command given: give search_query, open, click or find.");
	const settings =
		params["settings"] && typeof params["settings"] === "object"
			? (params["settings"] as Record<string, unknown>)
			: {};
	const rawContextSize = settings["search_context_size"];
	const contextSize =
		rawContextSize === "low" || rawContextSize === "medium" || rawContextSize === "high"
			? rawContextSize
			: undefined;
	const rawLength = params["response_length"];
	const responseLength =
		rawLength === "short" || rawLength === "medium" || rawLength === "long"
			? rawLength
			: undefined;

	const sections: string[] = [];
	const seen = new Set<string>();
	const results: { type: "text_result"; url: string; title: string }[] = [];

	// 1. Hosted web searches.
	for (const query of queries) {
		context.abortSignal?.throwIfAborted();
		const response = await fetchCodexTool(auth.responsesUrl, {
			method: "POST",
			headers: requestHeaders(auth),
			body: JSON.stringify(requestBody(query, auth, responseLength, contextSize)),
			...(context.abortSignal ? { signal: context.abortSignal } : {}),
			maxResponseBytes: WEB_SEARCH_MAX_RESPONSE_BYTES,
		});
		const { status, text } = response;
		if (status < 200 || status >= 300) {
			if (status === 401 || status === 403) {
				throw new Error(
					`OpenAI refused the web search (HTTP ${status}). Check the OpenAI provider in Settings: sign in again, or check that its account can use web search.`,
				);
			}
			let reason = "";
			try {
				const parsed = JSON.parse(text) as { error?: { message?: unknown } };
				const message = parsed?.error?.message;
				if (typeof message === "string") reason = message.trim().slice(0, 200);
			} catch {}
			throw new Error(
				"OpenAI web search failed: HTTP " +
					status +
					(reason ? " — " + response.redact(reason) : ""),
			);
		}
		const parsed = parseHostedResponse(text);
		if (!parsed.searched && !parsed.answer && parsed.sources.length === 0)
			throw new Error(
				"OpenAI did not run a web search for this query. Check that the search model supports hosted web search.",
			);
		if (queries.length > 1) sections.push(`## ${query.q}`);
		if (parsed.answer) sections.push(parsed.answer);
		// Sources the answer already links are not listed again.
		const listed = parsed.sources.filter(
			(source) => !parsed.answer.includes(source.url),
		);
		if (listed.length > 0) {
			sections.push(
				"Sources:\n" + listed.map((source) => "- " + linkFor(source)).join("\n"),
			);
		}
		for (const source of parsed.sources) {
			if (seen.has(source.url)) continue;
			seen.add(source.url);
			results.push({ type: "text_result", url: source.url, title: source.title });
		}
	}

	// 2. Opening pages, following their links and finding text in them.
	for (const item of opens) {
		context.abortSignal?.throwIfAborted();
		const ref = readText(item["ref_id"]);
		if (!ref) {
			sections.push("open: missing ref_id — give the page URL from a search result.");
			continue;
		}
		const lineno =
			typeof item["lineno"] === "number" && Number.isFinite(item["lineno"])
				? item["lineno"]
				: undefined;
		try {
			sections.push(renderPage(await getPage(ref, context.abortSignal), lineno));
		} catch (error) {
			context.abortSignal?.throwIfAborted();
			sections.push(pageErrorText(ref, error));
		}
	}
	for (const item of clicks) {
		context.abortSignal?.throwIfAborted();
		const ref = readText(item["ref_id"]);
		const id = typeof item["id"] === "number" && Number.isFinite(item["id"])
			? Math.floor(item["id"])
			: undefined;
		if (!ref || id === undefined) {
			sections.push("click: give ref_id (the page URL) and id (a link number from its Links list).");
			continue;
		}
		try {
			const page = await getPage(ref, context.abortSignal);
			const link = page.links.find((candidate) => candidate.id === id);
			if (!link) {
				sections.push(
					`No link [${id}] in ${page.finalUrl}: it lists ${page.links.length} links.`,
				);
				continue;
			}
			sections.push(renderPage(await getPage(link.url, context.abortSignal)));
		} catch (error) {
			context.abortSignal?.throwIfAborted();
			sections.push(pageErrorText(ref, error));
		}
	}
	for (const item of finds) {
		context.abortSignal?.throwIfAborted();
		const ref = readText(item["ref_id"]);
		const pattern = readText(item["pattern"]);
		if (!ref || !pattern) {
			sections.push('find: give ref_id (the page URL) and pattern (the text to find).');
			continue;
		}
		try {
			sections.push(findInPage(await getPage(ref, context.abortSignal), pattern));
		} catch (error) {
			context.abortSignal?.throwIfAborted();
			sections.push(pageErrorText(ref, error));
		}
	}

	const outputText = sections.join("\n\n").trim();
	if (!outputText) throw new Error("The web tool returned no output.");
	return {
		text: outputText,
		details: { output_text: outputText, search_results: results },
	};
}
