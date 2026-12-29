// Server facet of mourey.imagegen: persists settings and immutable Image originals.

import { bool, defineFacet, obj } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import {
	DEFAULT_IMAGEGEN_CONFIG,
	ImageKind,
	ImageData,
	type OutputFormat,
	ImagegenSettingsKind,
} from "./contract.ts";
import { imagegenPlugin } from "./plugin.ts";
import { inheritedSettings } from "./shared/roam-settings/inherited.ts";

const SettingsValue = imagegenPlugin.thingValue(
	ImagegenSettingsKind,
	"config",
	{
		version: 1,
		schema: obj({
			enabled: bool(),
		}),
		empty: DEFAULT_IMAGEGEN_CONFIG,
	},
);

const Original = imagegenPlugin.thingValue(ImageKind, "original", {
	version: 1,
	schema: ImageData,
	empty: { format: "png" as OutputFormat, data: "" },
});

export default defineFacet((host, _self) => {
	thingServer(host, ImageKind, {
		values: [Original],
		making: async ({ thing, input }, ctx) => {
			await Original.start(thing, input, ctx);
		},
		implement: ({ thing, self }) => {
			const original = Original.at(self, thing);
			return { readImage: async () => original.value.value };
		},
	});
	thingServer(host, ImagegenSettingsKind, {
		values: [SettingsValue],
		making: async (made, ctx) => {
			await SettingsValue.start(
				made.thing,
				await inheritedSettings(
					ImagegenSettingsKind,
					made,
					DEFAULT_IMAGEGEN_CONFIG,
					ctx,
				),
				ctx,
			);
		},
		implement: ({ thing, self }) => {
			const settings = SettingsValue.at(self, thing);
			return {
				enabled: () => self.derive([settings.value], ([s]) => s.enabled),
				setEnabled: async ({ enabled }, ctx) => {
					await settings.update((draft) => {
						draft.enabled = enabled;
						return draft;
					}, ctx);
					return enabled;
				},
			};
		},
	});
});
