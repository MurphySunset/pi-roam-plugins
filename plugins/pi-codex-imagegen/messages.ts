// Texts people read in mourey.imagegen.

import { imagegenPlugin } from "./plugin.ts";

export const messages = imagegenPlugin.messages({
	en: {
		image: "Image",
		read: "Read",
		download: "Download",
		fit: "Fit",
		zoomIn: "Zoom in",
		zoomOut: "Zoom out",
		exporting: "Exporting image",
		exported: "Exported image",
		openImage: "Open image",
		failed: "Could not display this image.",
		generating: "Generating images",
		created: "Generated images",
		help: "Checked image options",
		checking: "Checking image options",
		kindTitle: "Codex Images",
		tickUse: "Use",
		tickConfigure: "Configure",
		enabled: "Enable imagegen",
		enabledLine:
			"Generate and edit images from prompts, local files, or recent conversation images.",
		codexNote:
			"ChatGPT generates and edits PNG images through your Codex provider. Describe size and aspect ratio in the prompt.",
	},
});
