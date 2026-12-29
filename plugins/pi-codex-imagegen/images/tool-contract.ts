import {
	arr,
	bool,
	described,
	int,
	nul,
	obj,
	opt,
	str,
	union,
	type JsonValue,
} from "@earendil-works/pi-roam/v1";
import { ImageId } from "../contract.ts";
import { imagegenFields } from "../shared/tool-copy.ts";
import { MAX_EDIT_IMAGES } from "../shared/image-options.ts";

const SELECTOR_GUIDANCE =
	"Session Image Things. Generate: prompt without selectors. Edit: prompt + one source (image_ids, local paths or recent image count). Export on explicit request only: export_path + one image_ids entry, nothing else";

const SHARED_PROPERTIES = {
	name: opt(
		described(
			str({ min: 1, max: 64 }),
			"Short descriptive Image Thing name without extension",
		),
	),
	image_ids: opt(
		described(
			arr(ImageId, { min: 1, max: MAX_EDIT_IMAGES }),
			"Image Thing IDs in edit order",
		),
	),
	export_path: opt(
		described(str({ min: 1 }), "New file with original extension"),
	),
	prompt: opt(described(str(), imagegenFields.prompt)),
	transparent_background: opt(
		described(bool(), imagegenFields.transparent_background),
	),
	referenced_image_paths: opt(
		described(
			union([arr(str(), { max: MAX_EDIT_IMAGES }), nul()]),
			imagegenFields.referenced_image_paths,
		),
	),
	num_last_images_to_include: opt(
		described(
			union([int({ min: 1, max: MAX_EDIT_IMAGES }), nul()]),
			imagegenFields.num_last_images_to_include,
		),
	),
};

const CODEX_PARAMETERS = obj(SHARED_PROPERTIES);

export function usageDescription() { return `${SELECTOR_GUIDANCE}. Codex OAuth: PNG only. Include size and aspect ratio in prompt`; }

export function imageToolContract() {
	return {
		subject: (
			_args: unknown,
			result: { details?: JsonValue | undefined } | undefined,
		): Record<string, JsonValue> => {
			const data = result?.details;
			if (
				data &&
				typeof data === "object" &&
				!Array.isArray(data) &&
				Array.isArray(data["paths"]) &&
				JSON.stringify(data["paths"]).length < 950
			)
				return { paths: data["paths"] };
			const ids: string[] = [];
			if (
				data &&
				typeof data === "object" &&
				!Array.isArray(data) &&
				Array.isArray(data["ids"])
			)
				for (const id of data["ids"]) {
					if (
						typeof id !== "string" ||
						JSON.stringify({ ids: [...ids, id] }).length > 1024
					)
						break;
					ids.push(id);
				}
			return { ids };
		},
		description: `${usageDescription()}. {} → usage. In code: string → text(result), image → text(result.output_hint) for the saved image IDs; the session already displays the image. MUST NOT print or serialize base64`,
		parameters: CODEX_PARAMETERS,
	};
}
