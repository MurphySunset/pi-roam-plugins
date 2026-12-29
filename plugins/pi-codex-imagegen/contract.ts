// Public contract of mourey.imagegen.

import {
	admin,
	bool,
	editor,
	type IdOf,
	method,
	obj,
	oneOf,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { AgentTools } from "@earendil-works/pi-roam/v1/harness";
import {
	OUTPUT_FORMATS,
} from "./shared/image-options.ts";
import { messages } from "./messages.ts";
import { imagegenPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

export type { OutputFormat } from "./shared/image-options.ts";

export const DEFAULT_IMAGEGEN_CONFIG = {
	enabled: true,
};

/** Imagegen settings kind (`mourey.imagegen.settings`). */
export const ImagegenSettingsKind = imagegenPlugin.thing("settings", {
	implements: AgentTools,
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: {
		enabled: bool(),
	},
	methods: {
		setEnabled: method(obj({ enabled: bool() }), bool()),
	},
	ticks: {
		use: {
			label: messages.message("tickUse"),
			for: "agents",
			gives: [
				"enabled",
			],
			atLeast: viewer,
		},
		configure: {
			label: messages.message("tickConfigure"),
			for: "people",
			gives: [
				"enabled",
				"setEnabled",
			],
			atLeast: editor,
		},
	},
	input: obj({}),
	seed: { name: "Imagegen", input: {} },
});

export type ImagegenSettingsId = IdOf<typeof ImagegenSettingsKind>;
export const ImagegenSettingsId = str<ImagegenSettingsId>();

export const ImageView = imagegenPlugin.view("image");
export const ImageData = obj({ format: oneOf(...OUTPUT_FORMATS), data: str() });
export const ImageKind = imagegenPlugin.thing("image", {
	version: 1,
	make: { atLeast: editor },
	state: {},
	input: ImageData,
	methods: { readImage: method(obj({}), ImageData) },
	ticks: {
		read: {
			label: messages.message("read"),
			gives: ["readImage"],
			atLeast: viewer,
		},
	},
});
export type ImageId = IdOf<typeof ImageKind>;
export const ImageId = str<ImageId>();
