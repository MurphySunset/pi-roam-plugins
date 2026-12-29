// The temporary-session mark (`mourey.temp-sessions.mark`): one thing living in the place it marks, saying when that
// place goes away. The sweep on the server reads every mark's row and removes the places whose time is up. Data only:
// every facet imports it.
import { EpochMs, editor, type IdOf, int, method, obj, opt, str, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { tempSessionsPlugin as plugin } from "./plugin.ts";

/** The default life of a marked place: 12 hours. */
export const DEFAULT_HOURS = 12;

/** How long a mark may reach: 30 days. */
export const HOURS_MAX = 24 * 30;

/** An hour in milliseconds, for the arithmetic of an end. */
export const HOUR_MS = 3_600_000;

/** A mark's one view (`mourey.temp-sessions.mark`). */
export const MarkView = plugin.view("mark");

/** One mark: the place it lives in goes away once its `expiresAt` passes. */
export const MarkKind = plugin.thing("mark", {
	version: 1,
	make: { atLeast: editor },
	input: obj({ hours: opt(int({ min: 1, max: HOURS_MAX })) }),
	state: { expiresAt: EpochMs, markedAt: EpochMs, hours: int() },
	methods: {
		/** Moves the end `hours` further from now; answers the new `expiresAt`. */
		extend: method(obj({ hours: int({ min: 1, max: HOURS_MAX }) }), EpochMs),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["expiresAt", "markedAt", "hours"], atLeast: viewer },
		write: { label: messages.message("tickWrite"), gives: ["read", "extend"], atLeast: editor },
	},
});

/** A mark's id: a thing of `MarkKind`, and nothing else's. */
export type MarkId = IdOf<typeof MarkKind>;
export const MarkId = str<MarkId>();
