// What the worker's gate asks a person before a sensitive operation: a readable summary, its warnings and the JSON
// request, as the approval form shows them. Shared by the worker and its tests.

import { messages } from "./messages.ts";
import { plan } from "./operations.ts";

export type Approval = {
	readonly summary: string;
	readonly warning: string;
	readonly payload: string;
};

const t = messages.in(undefined);

/** "le produit" (French, with its article), by resource. */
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
		default:
			return resource;
	}
}

/** "produits", by resource (a batch's items). */
function items(resource: string): string {
	switch (resource) {
		case "products":
			return t("pluralProducts");
		case "variations":
			return t("pluralVariations");
		case "orders":
			return t("pluralOrders");
		case "coupons":
			return t("pluralCoupons");
		default:
			return resource;
	}
}

/**
 * The approval a `manage` request needs, or `undefined` when the operation runs at once (a read, a single create or
 * update) or the request is malformed (the tool itself answers the failure).
 */
export function approvalOf(raw: unknown): Approval | undefined {
	if (typeof raw !== "string") return undefined;
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return undefined;
	}
	let p: ReturnType<typeof plan>;
	try {
		p = plan(raw);
	} catch {
		return undefined;
	}
	if (!p.confirm) return undefined;
	if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
	const op = parsed as { resource?: unknown; action?: unknown; id?: unknown; parent?: unknown; data?: unknown };
	const resource = typeof op.resource === "string" ? op.resource : "";
	const action = typeof op.action === "string" ? op.action : "";
	const data = op.data !== null && typeof op.data === "object" && !Array.isArray(op.data)
		? (op.data as Record<string, unknown>)
		: undefined;
	let summary: string;
	if (resource === "refunds" && action === "create") {
		summary = t("refundOrder", String(op.parent ?? ""), typeof data?.amount === "string" ? data.amount : "");
	} else if (action === "delete") {
		summary = t("deleteItem", item(resource), String(op.id ?? ""));
	} else {
		const count = Array.isArray(op.data) ? op.data.length : 0;
		summary = t("batch", count, items(resource));
	}
	const warnings: string[] = [];
	if (resource === "refunds") warnings.push(t(data?.api_refund === true ? "warnRefundGateway" : "warnRefundManual"));
	if (action === "delete") warnings.push(t("warnDelete"));
	if (action === "batch") warnings.push(t("warnBatch"));
	if (resource === "orders") warnings.push(t("warnOrders"));
	return { summary, warning: warnings.join("\n"), payload: p.preview };
}
