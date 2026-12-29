import { Buffer } from "node:buffer";
import { validatedImageMime } from "./image-validation.ts";
import { recentConversationImageUrls } from "./history.ts";
import {
	MAX_EDIT_IMAGES,
} from "./image-options.ts";

export const MAX_IMAGE_BYTES = 32 * 1024 * 1024;

export interface ImagegenArgs {
	prompt: string;
	transparent_background?: boolean;
	referenced_image_paths?: string[] | null;
	num_last_images_to_include?: number | null;
}

type ImageRoute = { model: string };

interface ImageSources {
	readLocal: (path: string) => Promise<Uint8Array>;
	history: () => readonly object[] | Promise<readonly object[]>;
	selected?: () => Promise<string[]>;
}

function editImageDataUrl(value: string): string {
	const separator = value.indexOf(",");
	const metadata = separator >= 0 ? value.slice(0, separator) : "";
	const data = separator >= 0 ? value.slice(separator + 1) : "";
	if (
		!metadata.startsWith("data:image/") ||
		!metadata.endsWith(";base64") ||
		!data
	) {
		throw new Error("edit input is not a base64 image data URL");
	}
	return value;
}

async function editInputs(args: ImagegenArgs, sources: ImageSources) {
	const paths = args.referenced_image_paths ?? [];
	const count = args.num_last_images_to_include;
	if (paths.length > MAX_EDIT_IMAGES)
		throw new Error(
			"referenced_image_paths must contain at most " +
				MAX_EDIT_IMAGES +
				" paths",
		);
	if (sources.selected) {
		if (paths.length || count != null)
			throw new Error("Choose one image source.");
		const urls = await sources.selected();
		if (!urls.length || urls.length > MAX_EDIT_IMAGES)
			throw new Error("Select between 1 and " + MAX_EDIT_IMAGES + " images.");
		return urls.map(editImageDataUrl);
	}
	if (count != null) {
		if (paths.length)
			throw new Error(
				"provide only one of referenced_image_paths or num_last_images_to_include",
			);
		if (!Number.isInteger(count) || count < 1 || count > MAX_EDIT_IMAGES)
			throw new Error(
				"num_last_images_to_include must be between 1 and " + MAX_EDIT_IMAGES,
			);
		const images = recentConversationImageUrls(await sources.history(), count);
		if (images.length !== count)
			throw new Error(
				"Recent conversation images: " +
					images.length +
					" available, " +
					count +
					" requested",
			);
		return images.map(editImageDataUrl);
	}
	return Promise.all(
		paths.map(async (path) => {
			const bytes = await sources.readLocal(path);
			if (bytes.byteLength > MAX_IMAGE_BYTES)
				throw new Error(
					"edit image exceeds " + MAX_IMAGE_BYTES + " bytes: " + path,
				);
			const mime = validatedImageMime(bytes);
			if (!mime)
				throw new Error("edit image must be PNG, JPEG, GIF, or WebP: " + path);
			return (
				"data:" +
				mime +
				";base64," +
				Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString(
					"base64",
				)
			);
		}),
	);
}

export async function buildImageRequest(
	args: ImagegenArgs,
	route: ImageRoute,
	sources: ImageSources,
) {
	if (!args.prompt.trim())
		throw new Error("imagegen requires a non-empty prompt.");
	const format = "png" as const;
	const background =
		args.transparent_background === true ? "transparent" : "opaque";
	const body = {
		prompt: args.prompt,
		model: route.model,
		background,
		quality: "auto", size: "auto",
	};
	const inputs = await editInputs(args, sources);
	if (!inputs.length)
		return { operation: "generations", format, body } as const;
	return {
		operation: "edits",
		format,
		body: { ...body, images: inputs.map((image_url) => ({ image_url })) },
	} as const;
}
