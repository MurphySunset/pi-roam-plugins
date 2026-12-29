// The plugin's texts people read: its ticks' labels, its kind's and view's titles, its buttons.

import { tempSessionsPlugin } from "./plugin.ts";

export const messages = tempSessionsPlugin.messages({
	en: {
		kindTitle: "Temporary session",
		tickRead: "Read",
		tickWrite: "Manage",
		view: "Goes away",
		goesAwayAt: "Goes away at",
		markedFor: (hours: number) => `Marked for ${hours} h`,
		extend: "Extend",
	},
	fr: {
		kindTitle: "Session temporaire",
		tickRead: "Lire",
		tickWrite: "Gérer",
		view: "Elle part",
		goesAwayAt: "Elle part le",
		markedFor: (hours: number) => `Marquée pour ${hours} h`,
		extend: "Prolonger",
	},
});
