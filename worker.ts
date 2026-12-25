import { RECENCY_UNIT, WEB_DESCRIPTION, WEB_REFS } from "./shared/tool-copy.ts";
import {
	agentTool,
	arr,
	contribute,
	defineFacet,
	described,
	num,
	obj,
	oneOf,
	opt,
	str,
	unknown,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import {
	againWhen,
	defineTool,
	type InterfaceHeld,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { codexModel, heldCodexProvider, searchWithCodex } from "./codex.ts";
import { WebSettingsKind } from "./contract.ts";
import { webPlugin } from "./plugin.ts";
import { sources } from "./sources/links.ts";
import { activity } from "./sources/activity.ts";

const MAX_OUTPUT_BYTES = 128 * 1024;

const query = obj(
	{
		q: str(),
		recency: opt(described(num(), RECENCY_UNIT)),
		domains: opt(arr(str())),
	},
	{ open: true },
);
const parameters = obj(
	{
		search_query: opt(arr(query)),
		response_length: opt(oneOf("short", "medium", "long")),
		settings: opt(
			obj(
				{ search_context_size: opt(oneOf("low", "medium", "high")) },
				{ open: true },
			),
		),
	},
	{ open: true },
);

type Args = {
	search_query?: Array<{ q?: unknown; recency?: unknown; domains?: unknown }>;
	response_length?: unknown;
	settings?: { search_context_size?: unknown };
};

/** The queries to send, each with its domain and recency note. */
function queriesOf(args: Args, length: unknown): string[] {
	const items = Array.isArray(args.search_query) ? args.search_query : [];
	const questions = items.flatMap((item) => {
		if (!item || typeof item !== "object") return [];
		const q = typeof item.q === "string" ? item.q.trim() : "";
		if (!q) return [];
		let text = q;
		if (Array.isArray(item.domains) && item.domains.length > 0) {
			const domains = item.domains
				.filter((d): d is string => typeof d === "string" && d.trim() !== "")
				.map((d) => d.trim());
			if (domains.length > 0)
				text += `\nOnly use sources from these sites: ${domains.join(", ")}.`;
		}
		if (
			typeof item.recency === "number" &&
			Number.isFinite(item.recency) &&
			item.recency > 0
		)
			text += `\nPrefer results from the last ${Math.round(item.recency)} days.`;
		return [text];
	});
	if (questions.length === 0) return [];
	const guide =
		length === "short"
			? "Answer in one or two sentences."
			: length === "long"
				? "Answer in a few paragraphs."
				: "Answer in a short paragraph.";
	return questions.slice(0, 8).map((text) => `${text}\n${guide}`);
}

export default defineFacet((host) => {
	const name = agentTool(WebSettingsKind.name, "run");
	contribute(host, webPlugin.id("worker"), (object) => {
		let providers: readonly InterfaceHeld<typeof ModelProvider>[] = [];
		thingHarness(object, ModelProvider, (things) => {
			providers = things;
			return {};
		});
		thingHarness(object, WebSettingsKind, (things) => {
			const nearest = things.at(-1);
			const use = nearest ? withTicks(nearest.ref, "use") : undefined;
			if (!use) return {};
			const again = againWhen([use.enabled], (v) => v);
			if (!use.enabled.value) return { again };

			const tool = defineTool({
				name,
				description: WEB_DESCRIPTION,
				subject: (args, result) => {
					const data = result?.structuredOutput;
					const summary = activity(args);
					return {
						...summary,
						sources: sources(
							data && typeof data === "object" && !Array.isArray(data)
								? data["search_results"]
								: undefined,
							1024 - JSON.stringify(summary).length,
						),
					};
				},
				parameters,
				structuredOutputSchema: unknown(),
				replay: "unsafe",
				outputLimits: {
					maxBytes: MAX_OUTPUT_BYTES,
					maxLines: Number.MAX_SAFE_INTEGER,
				},
				async execute(args, api, context) {
					context.abortSignal?.throwIfAborted();
					const current = (await api.agent(context)).model?.provider;
					const provider = heldCodexProvider(providers, current);
					if (!provider)
						throw new Error("Connect an OpenAI Codex provider in Settings.");
					const model = codexModel(api, provider.thing, use.model.value);
					const queries = queriesOf(
						args as Args,
						(args as Args).response_length,
					);
					if (queries.length === 0)
						throw new Error(
							"Give at least one search_query with a non-empty q.",
						);
					const rawSize = (args as Args).settings?.search_context_size;
					const contextSize =
						rawSize === "low" || rawSize === "medium" || rawSize === "high"
							? rawSize
							: undefined;
					const answerParts: string[] = [];
					const found = new Map<string, { url: string; title: string }>();
					for (const queryText of queries) {
						const result = await searchWithCodex(
							api,
							model,
							queryText,
							context,
							contextSize,
						);
						if (result.answer) answerParts.push(result.answer);
						for (const source of result.sources)
							if (!found.has(source.url)) found.set(source.url, source);
					}
					const sourceList = [...found.values()];
					const outputText = answerParts.join("\n\n");
					const details = {
						output_text: outputText,
						search_results: [{ entries: sourceList }],
					};
					const text =
						outputText +
						"\n\nSources:\n" +
						sourceList
							.map(
								(source, index) =>
									`${index + 1}. ${source.title || source.url} — ${source.url}`,
							)
							.join("\n");
					return {
						output: [{ type: "text" as const, text }],
						structuredOutput: details,
						details: { webRun: details },
					};
				},
			});
			return {
				description: "Codex web search",
				tools: [tool],
				prompt: [
					{
						key: "web_refs",
						render: () => WEB_REFS,
					},
				],
				again,
			};
		});
	});
});
