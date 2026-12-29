// Page fetching for the OpenAI provider's search mode: the Responses API's hosted web_search finds
// pages and their URLs, and these functions open them — HTML to text with line numbers, links to
// follow, nothing else. Only public http(s) addresses are fetched (no local, private or link-local
// hosts), whatever the address says.
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export type PageLink = { readonly id: number; readonly url: string; readonly text: string };
export type Page = {
	readonly url: string;
	readonly finalUrl: string;
	readonly title: string;
	readonly lines: readonly string[];
	readonly links: readonly PageLink[];
};

export class PageFetchError extends Error {}

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 20_000;
const MAX_LINES = 4000;
const MAX_LINE_CHARS = 2000;
const MAX_LINKS = 200;
const USER_AGENT =
	"Mozilla/5.0 (compatible; PiCodexWebSearch/0.3; +https://github.com/MurphySunset/pi-codex-websearch)";

// --- Address guard -----------------------------------------------------------

function blockedV4(address: string): boolean {
	const parts = address.split(".").map(Number);
	if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255))
		return true;
	const [a, b, c] = parts as [number, number, number, number];
	// 0.0.0.0/8, 10/8, 127/8 (loopback)
	if (a === 0 || a === 10 || a === 127) return true;
	// 100.64.0.0/10 (carrier-grade NAT)
	if (a === 100 && b >= 64 && b <= 127) return true;
	// 169.254.0.0/16 (link-local, cloud metadata)
	if (a === 169 && b === 254) return true;
	// 172.16.0.0/12
	if (a === 172 && b >= 16 && b <= 31) return true;
	// 192.0.0.0/24 (IETF protocol assignments), 192.0.2.0/24 (TEST-NET-1)
	if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
	// 192.88.99.0/24 (6to4 relay), 192.168.0.0/16
	if (a === 192 && b === 88 && c === 99) return true;
	if (a === 192 && b === 168) return true;
	// 198.18.0.0/15 (benchmarks), 198.51.100.0/24 (TEST-NET-2), 203.0.113.0/24 (TEST-NET-3)
	if (a === 198 && (b === 18 || b === 19)) return true;
	if (a === 198 && b === 51 && c === 100) return true;
	if (a === 203 && b === 0 && c === 113) return true;
	// 224.0.0.0/4 (multicast) and 240.0.0.0/4 (reserved, broadcast)
	if (a >= 224) return true;
	return false;
}

function blockedV6(address: string): boolean {
	const lower = address.toLowerCase().split("%")[0] ?? "";
	if (lower === "::" || lower === "::1") return true;
	const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
	if (mapped) return blockedV4(mapped[1] ?? "");
	// fc00::/7 (unique local), fe80::/10 (link-local), ff00::/8 (multicast)
	if (/^f[cd][0-9a-f]{2}:/.test(lower)) return true;
	if (/^fe[89ab][0-9a-f]:/.test(lower)) return true;
	if (/^ff[0-9a-f]{2}:/.test(lower)) return true;
	// ::ffff:0:0/96 and 64:ff9b::/96 translation prefixes are refused outright.
	if (lower.startsWith("64:ff9b:")) return true;
	return false;
}

function blockedAddress(address: string): boolean {
	const family = isIP(address);
	if (family === 4) return blockedV4(address);
	if (family === 6) return blockedV6(address);
	return true;
}

/** Refuses a URL that would reach the machine itself, its network or another local address. */
async function checkPublicUrl(url: URL): Promise<void> {
	if (url.protocol !== "http:" && url.protocol !== "https:")
		throw new PageFetchError("only http(s) addresses can be opened");
	if (url.username || url.password)
		throw new PageFetchError("addresses with a user name or password are not opened");
	const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
	if (
		!host ||
		host === "localhost" ||
		host.endsWith(".localhost") ||
		host.endsWith(".local") ||
		host.endsWith(".internal") ||
		host.endsWith(".home.arpa")
	)
		throw new PageFetchError("the address points to a local host");
	if (isIP(host)) {
		if (blockedAddress(host))
			throw new PageFetchError("the address is a private or local address");
		return;
	}
	let rows;
	try {
		rows = await lookup(host, { all: true, verbatim: true });
	} catch {
		throw new PageFetchError("DNS lookup failed");
	}
	if (!rows.length) throw new PageFetchError("DNS lookup found no address");
	for (const row of rows)
		if (blockedAddress(row.address))
			throw new PageFetchError("the address is a private or local address");
}

// --- Text helpers ------------------------------------------------------------

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
	nbsp: " ",
	rsquo: "’",
	lsquo: "‘",
	rdquo: "”",
	ldquo: "“",
	mdash: "—",
	ndash: "–",
	hellip: "…",
	laquo: "«",
	raquo: "»",
	eacute: "é",
	egrave: "è",
	agrave: "à",
	ccedil: "ç",
	oelig: "œ",
};

function decodeEntities(text: string): string {
	return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]+);/g, (match, body: string) => {
		if (body.startsWith("#")) {
			const hex = body[1] === "x" || body[1] === "X";
			const code = Number.parseInt(hex ? body.slice(2) : body.slice(1), hex ? 16 : 10);
			return Number.isFinite(code) && code > 0 && code <= 0x10ffff
				? String.fromCodePoint(code)
				: match;
		}
		return NAMED_ENTITIES[body.toLowerCase()] ?? match;
	});
}

function oneLine(text: string): string {
	return text.replace(/\s+/g, " ").trim();
}

function stripTags(html: string): string {
	return html.replace(/<[^>]*>/g, " ");
}

function cleanLine(text: string): string {
	const line = oneLine(decodeEntities(text));
	return line.length > MAX_LINE_CHARS ? line.slice(0, MAX_LINE_CHARS - 1) + "…" : line;
}

function absoluteLink(href: string, base: string): string | undefined {
	const raw = href.trim();
	if (!raw || raw.startsWith("#")) return undefined;
	if (/^(javascript|mailto|tel|data|file|ftp):/i.test(raw)) return undefined;
	let url: URL;
	try {
		url = new URL(raw, base);
	} catch {
		return undefined;
	}
	if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
	if (url.username || url.password) return undefined;
	url.hash = "";
	return url.href;
}

const ANCHOR = /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi;
const HREF = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i;

/** One HTML document as a page: title, text lines with links marked [n], and the links by id. */
export function htmlToPage(html: string, baseUrl: string): {
	title: string;
	lines: string[];
	links: PageLink[];
} {
	const titleMatch = /<title[^>]*>([\s\S]*?)<\/title\s*>/i.exec(html);
	const title = titleMatch ? oneLine(decodeEntities(stripTags(titleMatch[1] ?? ""))).slice(0, 300) : "";

	const links: PageLink[] = [];
	const byUrl = new Map<string, number>();
	const withLinks = html.replace(ANCHOR, (_all: string, attrs: string, inner: string) => {
		const label = oneLine(decodeEntities(stripTags(inner)));
		const href = HREF.exec(attrs);
		const url = href
			? absoluteLink(decodeEntities(href[1] ?? href[2] ?? href[3] ?? ""), baseUrl)
			: undefined;
		if (!url) return inner;
		let id = byUrl.get(url);
		if (id === undefined) {
			if (links.length >= MAX_LINKS) return label || url;
			id = links.length;
			byUrl.set(url, id);
			links.push({ id, url, text: label.slice(0, 200) });
		}
		return `${label} [${id}]`;
	});

	const cleaned = withLinks
		.replace(/<!--[\s\S]*?-->/g, " ")
		.replace(/<(script|style|noscript|svg|template|iframe|object|video|audio|canvas|head)\b[\s\S]*?<\/\1\s*>/gi, " ")
		.replace(/<br\b[^>]*>/gi, "\n")
		.replace(/<li\b[^>]*>/gi, "\n- ")
		.replace(
			/<\/(p|div|li|h[1-6]|tr|table|section|article|blockquote|pre|ul|ol|dl|dd|dt|figcaption|header|footer|main|nav|aside|title)\s*>/gi,
			"\n",
		)
		.replace(/<(p|div|tr|blockquote|pre|section|article|h[1-6])\b[^>]*>/gi, "\n")
		.replace(/<[^>]*>/g, " ");

	const lines: string[] = [];
	for (const raw of cleaned.split(/\r?\n/)) {
		const line = cleanLine(raw);
		if (!line) continue;
		lines.push(line);
		if (lines.length >= MAX_LINES) break;
	}
	return { title, lines, links };
}

export function textToPage(text: string): { title: string; lines: string[]; links: PageLink[] } {
	const lines: string[] = [];
	for (const raw of text.split(/\r?\n/)) {
		const line = cleanLine(raw);
		if (line) lines.push(line);
		if (lines.length >= MAX_LINES) break;
	}
	return { title: "", lines, links: [] };
}

// --- Fetching ----------------------------------------------------------------

async function readBounded(response: Response, maxBytes: number): Promise<Uint8Array> {
	const length = Number(response.headers.get("content-length"));
	if (Number.isFinite(length) && length > maxBytes)
		throw new PageFetchError(`the page is larger than ${maxBytes} bytes`);
	if (!response.body) return new Uint8Array();
	const reader = response.body.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			total += value.byteLength;
			if (total > maxBytes) {
				await reader.cancel().catch(() => {});
				chunks.push(value.subarray(0, Math.max(0, value.byteLength - (total - maxBytes))));
				break;
			}
			chunks.push(value);
		}
	} finally {
		reader.releaseLock();
	}
	const out = new Uint8Array(Math.min(total, maxBytes));
	let offset = 0;
	for (const chunk of chunks) {
		if (offset >= out.length) break;
		const part = chunk.subarray(0, Math.min(chunk.byteLength, out.length - offset));
		out.set(part, offset);
		offset += part.byteLength;
	}
	return out;
}

function charsetOf(contentType: string | null): string {
	const match = /charset\s*=\s*"?([^";\s]+)/i.exec(contentType ?? "");
	return match?.[1]?.toLowerCase() || "utf-8";
}

function decodeText(bytes: Uint8Array, charset: string): string {
	try {
		return new TextDecoder(charset).decode(bytes);
	} catch {
		return new TextDecoder("utf-8").decode(bytes);
	}
}

/** Fetches one public page and turns it into text lines and links (HTML, plain text, JSON). */
export async function fetchPage(rawUrl: string, signal?: AbortSignal): Promise<Page> {
	let current: URL;
	try {
		current = new URL(rawUrl);
	} catch {
		throw new PageFetchError("not a valid address");
	}
	const requested = current.href;
	const timeout = AbortSignal.timeout(TIMEOUT_MS);
	const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
	for (let redirects = 0; ; redirects++) {
		await checkPublicUrl(current);
		const response = await fetch(current, {
			method: "GET",
			redirect: "manual",
			headers: {
				"user-agent": USER_AGENT,
				accept: "text/html, application/xhtml+xml, text/plain;q=0.9, */*;q=0.5",
				"accept-language": "en, fr;q=0.8",
			},
			signal: combined,
		}).catch((error: unknown) => {
			if (timeout.aborted) throw new PageFetchError("the page took too long to answer");
			throw new PageFetchError("the request failed");
		});
		const location = response.headers.get("location");
		if (response.status >= 300 && response.status < 400 && location) {
			await response.body?.cancel().catch(() => {});
			if (redirects >= MAX_REDIRECTS)
				throw new PageFetchError("too many redirects");
			let next: URL;
			try {
				next = new URL(location, current);
			} catch {
				throw new PageFetchError("a redirect pointed to an invalid address");
			}
			current = next;
			continue;
		}
		if (!response.ok) {
			await response.body?.cancel().catch(() => {});
			throw new PageFetchError(`the page answered HTTP ${response.status}`);
		}
		const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
		const bytes = await readBounded(response, MAX_BYTES);
		const text = decodeText(bytes, charsetOf(contentType));
		let parsed: { title: string; lines: string[]; links: PageLink[] };
		if (
			contentType.includes("text/html") ||
			contentType.includes("application/xhtml") ||
			(!contentType && /^\s*(<!doctype html|<html)/i.test(text))
		)
			parsed = htmlToPage(text, current.href);
		else if (
			!contentType ||
			contentType.startsWith("text/") ||
			contentType.includes("json") ||
			contentType.includes("xml")
		)
			parsed = textToPage(text);
		else
			throw new PageFetchError(`unsupported page type (${contentType.split(";")[0]?.trim() || "unknown"})`);
		return {
			url: requested,
			finalUrl: current.href,
			title: parsed.title,
			lines: parsed.lines,
			links: parsed.links,
		};
	}
}
