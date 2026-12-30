// What the worker's gate asks a person before a sensitive operation: a readable summary, its warnings and the request,
// as the approval form shows them. Shared by the worker and its tests.

import { messages } from "./messages.ts";
import { plan, type Plan } from "./operations.ts";

export type Approval = {
	readonly summary: string;
	readonly warning: string;
	readonly payload: string;
};

const t = messages.in(undefined);

/** The French item name of a collection, with its article. */
function item(resource: string): string {
	switch (resource) {
		case "products":
			return t("itemProducts");
		case "categories":
			return t("itemCategories");
		case "variations":
			return t("itemVariations");
		case "orders":
			return t("itemOrders");
		case "coupons":
			return t("itemCoupons");
		case "customers":
			return t("itemCustomers");
		case "notes":
			return t("itemNotes");
		case "refunds":
			return t("itemRefunds");
		case "media":
			return t("itemMedia");
		case "pages":
			return t("itemPages");
		case "posts":
			return t("itemPosts");
		case "users":
			return t("itemUsers");
		default:
			return resource;
	}
}

/** How many entries a batch body changes: WooCommerce (create/update/delete) or WordPress (requests). */
function batchCount(body: string | undefined): number {
	if (body === undefined) return 0;
	let parsed: unknown;
	try {
		parsed = JSON.parse(body);
	} catch {
		return 0;
	}
	if (Array.isArray(parsed)) return parsed.length;
	if (parsed === null || typeof parsed !== "object") return 0;
	let count = 0;
	for (const value of Object.values(parsed as Record<string, unknown>)) {
		if (Array.isArray(value)) count += value.length;
	}
	return count;
}

function objectOf(body: string | undefined): Record<string, unknown> | undefined {
	if (body === undefined) return undefined;
	try {
		const parsed: unknown = JSON.parse(body);
		return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
			? (parsed as Record<string, unknown>)
			: undefined;
	} catch {
		return undefined;
	}
}

/**
 * The approval a `manage` request needs, or `undefined` when the request runs at once (a read, a single create or
 * update) or is malformed (the tool itself answers the failure).
 */
export function approvalOf(raw: unknown): Approval | undefined {
	if (typeof raw !== "string") return undefined;
	let p: Plan;
	try {
		p = plan(raw);
	} catch {
		return undefined;
	}
	if (!p.confirm) return undefined;
	const parts = p.path.split("/");
	const warnings: string[] = [];
	let summary: string;
	if (p.method === "DELETE") {
		const last = parts.at(-1) ?? p.path;
		const numeric = /^\d+$/.test(last);
		const resource = numeric ? (parts.at(-2) ?? "") : last;
		summary = numeric ? t("deleteItem", item(resource), last) : t("deletePath", p.path);
		warnings.push(t("warnDelete"));
	} else if (/(^|\/)batch$/.test(p.path)) {
		summary = t("batchPath", p.path, batchCount(p.body));
		warnings.push(t("warnBatch"));
	} else if (/\/refunds$/.test(p.path)) {
		const order = parts.at(-2) ?? "";
		const body = objectOf(p.body);
		const amount = typeof body?.amount === "string" ? body.amount : "";
		summary = t("refundOrder", order, amount);
		warnings.push(t(body?.api_refund === true ? "warnRefundGateway" : "warnRefundManual"));
	} else {
		summary = `${p.method} ${p.path}`;
	}
	if (/(^|\/)orders(\/|$)/.test(p.path)) warnings.push(t("warnOrders"));
	return { summary, warning: warnings.join("\n"), payload: p.preview };
}
