// Une requête REST WordPress/WooCommerce telle qu’on la taperait directement sur l’API : méthode, route relative à
// /wp-json/, paramètres d’URL, corps JSON complet, ou téléversement multipart d’un fichier local. Aucune liste blanche
// de champs : wc/v3, wp/v2 et les autres routes passent entières. Seules les opérations destructrices (DELETE, lot,
// remboursement) demandent la confirmation d’une personne (voir approval.ts).

import { Buffer } from "node:buffer";
import { readFile } from "node:fs/promises";
import { MAX_REQUEST } from "./limits.ts";

const BASE = "https://www.cafes-querry.com/wp-json/";
const METHODS = ["GET", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"] as const;
const MAX_PATH = 500;
const MAX_QUERY = 200;
const MAX_PREVIEW = 30_000;
const MAX_RESPONSE = 400_000;
const MIME: Record<string, string> = {
	webp: "image/webp",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	png: "image/png",
	gif: "image/gif",
	avif: "image/avif",
	svg: "image/svg+xml",
	pdf: "application/pdf",
	mp3: "audio/mpeg",
	mp4: "video/mp4",
};

type Row = Record<string, unknown>;

export class Invalid extends Error {}

export type Plan = {
	url: URL;
	method: string;
	path: string;
	read: boolean;
	confirm: boolean;
	title: string;
	preview: string;
	body?: string;
	upload?: { path: string; name: string; fields: Record<string, string> };
};

function ensure(condition: unknown, message: string): asserts condition {
	if (!condition) throw new Invalid(message);
}

function row(value: unknown, what = "Objet JSON"): asserts value is Row {
	ensure(value !== null && typeof value === "object" && !Array.isArray(value), `${what} attendu`);
}

function primitive(value: unknown): value is string | number | boolean {
	return (
		typeof value === "string" ||
		typeof value === "boolean" ||
		(typeof value === "number" && Number.isFinite(value))
	);
}

/** La route relative : sans slash de bord, sans query, sans remontée ni schéma. */
function route(raw: unknown): string {
	ensure(typeof raw === "string", "path texte attendu");
	const path = raw.trim().replace(/^\/+|\/+$/g, "");
	ensure(path.length > 0 && path.length <= MAX_PATH, "path vide ou trop long");
	ensure(!/[\s?#\\\u0000-\u001f\u007f]/.test(path), "path invalide");
	ensure(!path.includes("//") && !path.includes(":"), "path invalide");
	for (const part of path.split("/")) ensure(part !== "" && part !== "." && part !== "..", "path invalide");
	return path;
}

function params(raw: unknown): URLSearchParams {
	const search = new URLSearchParams();
	if (raw === undefined) return search;
	row(raw, "query");
	let count = 0;
	for (const [key, value] of Object.entries(raw)) {
		ensure(
			key.length > 0 && key.length <= 200 && !/[\u0000-\u001f\u007f]/.test(key),
			"Paramètre de requête invalide",
		);
		for (const item of Array.isArray(value) ? value : [value]) {
			ensure(primitive(item), `Valeur invalide pour ${key}`);
			ensure(++count <= MAX_QUERY, "Trop de paramètres de requête");
			search.append(key, String(item));
		}
	}
	return search;
}

function mime(name: string): string {
	return MIME[name.toLowerCase().split(".").pop() ?? ""] ?? "application/octet-stream";
}

export function plan(raw: string): Plan {
	ensure(typeof raw === "string" && raw.length <= MAX_REQUEST, "Requête trop grande");
	let input: unknown;
	try {
		input = JSON.parse(raw);
	} catch {
		throw new Invalid("JSON invalide");
	}
	row(input);
	const keys = ["method", "path", "query", "body", "file"];
	ensure(
		Object.keys(input).every(k => keys.includes(k)),
		`Paramètres autorisés : ${keys.join(", ")}`,
	);
	const method = input.method === undefined ? "GET" : String(input.method).toUpperCase();
	ensure((METHODS as readonly string[]).includes(method), "Méthode invalide (GET, OPTIONS, POST, PUT, PATCH, DELETE)");
	const path = route(input.path);
	const url = new URL(BASE + path);
	url.search = params(input.query).toString();
	let body: string | undefined;
	let upload: Plan["upload"];
	if (input.file !== undefined) {
		ensure(method === "POST", "Téléversement : méthode POST attendue");
		ensure(
			typeof input.file === "string" && input.file.trim().length > 0 && input.file.length <= 500,
			"file : chemin attendu",
		);
		const fields: Record<string, string> = {};
		if (input.body !== undefined) {
			row(input.body, "body");
			for (const [k, v] of Object.entries(input.body)) {
				ensure(primitive(v), `Champ de formulaire invalide : ${k}`);
				fields[k] = String(v);
			}
		}
		const given = input.file.trim();
		upload = { path: given, name: given.split(/[\\/]/).pop() || "fichier", fields };
	} else if (input.body !== undefined) {
		ensure(method !== "GET", "Pas de body pour GET");
		body = JSON.stringify(input.body);
		ensure(body.length <= MAX_REQUEST, "Corps de requête trop grand");
	}
	const read = method === "GET" || method === "OPTIONS";
	const confirm =
		method === "DELETE" ||
		(method === "POST" && /(^|\/)batch$/.test(path)) ||
		(method === "POST" && /^wc\/v\d+\/orders\/\d+\/refunds$/.test(path));
	const normalized = {
		method,
		path,
		...(input.query === undefined ? {} : { query: input.query }),
		...(input.body === undefined ? {} : { body: input.body }),
		...(input.file === undefined ? {} : { file: input.file }),
	};
	const preview = JSON.stringify(normalized, null, 2);
	return {
		url,
		method,
		path,
		read,
		confirm,
		title: `${method} ${path}`,
		preview: preview.length > MAX_PREVIEW ? `${preview.slice(0, MAX_PREVIEW - 1)}…` : preview,
		body,
		upload,
	};
}

export async function execute(p: Plan, bytes: Uint8Array, request = fetch) {
	const headers: Record<string, string> = {
		Authorization: `Basic ${Buffer.from(bytes).toString("base64")}`,
		Accept: "application/json",
	};
	let body: BodyInit | undefined;
	if (p.upload) {
		let data: Uint8Array;
		try {
			data = await readFile(p.upload.path);
		} catch {
			throw new Invalid(`Fichier illisible : ${p.upload.path}`);
		}
		const form = new FormData();
		for (const [k, v] of Object.entries(p.upload.fields)) form.append(k, v);
		form.append("file", new Blob([data as BlobPart], { type: mime(p.upload.name) }), p.upload.name);
		body = form;
	} else if (p.body !== undefined) {
		headers["Content-Type"] = "application/json";
		body = p.body;
	}
	const response = await request(p.url, {
		method: p.method,
		body,
		headers,
		redirect: "error",
		signal: AbortSignal.timeout(p.upload ? 60_000 : 30_000),
	});
	const text = await response.text();
	if (!response.ok) {
		let detail = "";
		try {
			const parsed = JSON.parse(text) as { code?: unknown; message?: unknown };
			detail = [parsed?.code, parsed?.message]
				.filter((x): x is string => typeof x === "string" && x.length > 0)
				.join(" : ");
		} catch {
			// Réponse non JSON : le statut suffit.
		}
		throw new Invalid(`HTTP ${response.status}${detail ? ` — ${detail.slice(0, 500)}` : ""}`);
	}
	ensure(
		text.length <= MAX_RESPONSE,
		`Réponse trop longue (${text.length} caractères) : restreindre avec _fields, per_page et page`,
	);
	return text === "" ? "{}" : text;
}
