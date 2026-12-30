// The plugin's declarations: the catalog thing (credentials, journal; the agents' shop operations) and the approval
// request a person answers before a sensitive operation runs.

import { admin, arr, bool, editor, int, method, obj, participant, str } from "@earendil-works/pi-roam/v1";
import { MAX_REQUEST } from "./limits.ts";
import { messages } from "./messages.ts";
import { woo } from "./plugin.ts";

export const view = woo.view("catalog");
export const term = str({ min: 2, max: 80 });
export const results = obj({ products: arr(obj({ id: int(), name: str(), sku: str(), price: str(), stock: str() })) });

/** The queue a version 3 catalog kept in its ledger (removed in version 4: approvals are requests now). */
export const Pending = obj({ id: str(), actor: str(), request: str(), expires: str() });

const CatalogV3 = woo.thing("catalog", {
	version: 3,
	make: { atLeast: admin },
	input: obj({}),
	state: { configured: bool(), queue: arr(Pending), history: arr(str()) },
	methods: {
		operate: method(obj({ request: str({ max: 32000 }) }), str()),
		decide: method(obj({ id: str(), approve: bool() })),
		wordpress: method(obj({ login: str({ max: 64 }), password: str({ max: 128 }) })),
		configure: method(obj({ key: str({ max: 50 }), secret: str({ max: 50 }) })),
		search: method(obj({ query: term }), results),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["configured", "search", "operate"], atLeast: editor },
		review: {
			label: messages.message("tickReview"),
			for: "people",
			gives: ["queue", "history", "decide"],
			atLeast: editor,
		},
		setup: { label: messages.message("tickSetup"), gives: ["read", "configure", "wordpress"], atLeast: admin },
	},
});

/**
 * Version 4: the confirmation queue and `decide` leave the object. The worker's gate on the `manage` tool raises an
 * approval request instead (its card under the call, its row in the Inbox) and parks the call until a person answers.
 */
export const CatalogV4 = CatalogV3.evolve((e) =>
	e.removeState("queue").removeMethod("decide").changeTick("review", { gives: ["history"] }),
);

/**
 * Version 5: the `read` tick asks Participant of a session's agents, Editor of people. A session's own agents are
 * Editor of their session, and a thing living above a session gives them Participant through it ("a thing from above":
 * `max(min(role at the session, Participant), role where the thing lives)`): put the object at Global (Pi) or any
 * place above the sessions and every session's agents manage the shop without a role on the object, while configuring
 * it (`setup`: checking and saving the credentials) stays Admin's.
 */
export const CatalogV5 = CatalogV4.evolve((e) => e, {
	atLeast: { read: { people: "editor", agents: "participant" } },
});

/**
 * Version 6: `operate` takes a generic WordPress/WooCommerce REST request (method, path, query, body, file) up to 1 MB.
 */
export const Catalog = CatalogV5.evolve((e) => e.args("operate", obj({ request: str({ max: MAX_REQUEST }) })));

/**
 * Run a sensitive operation (delete, batch, refund) on the shop? A person in the session (Participant or above)
 * confirms it or declines; the first answer settles it and wakes the parked tool call (`notice: false`).
 */
export const WooApproval = woo.request("approval", {
	version: 1,
	input: obj({ summary: str({ max: 200 }), warning: str({ max: 600 }), payload: str({ max: 32000 }) }),
	answer: obj({ allow: bool() }),
	answeredBy: { atLeast: participant },
	// Raised by the session's agents, from the manage call the gate parks: its card shows under that call.
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	title: messages.message("requestTitle"),
	describe: ({ summary }) => summary,
	waiting: messages.in(undefined)("requestWaiting"),
});
