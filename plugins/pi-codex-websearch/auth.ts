import type { Context, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { withTicks } from "@earendil-works/pi-roam/v1";
import type {
	ModelId,
	ModelProvider,
	ProviderId,
} from "@earendil-works/pi-roam/v1/providers";
import {
	chord,
	type ToolExecutionApi,
} from "@earendil-works/pi-roam/v1/worker";
import type { InterfaceHeld } from "@earendil-works/pi-roam/v1/worker/harness";

import { accountIdFromAuth, bearerToken } from "./shared/codex-http/auth.ts";
import {
	resolveCodexApiProviderBaseUrl,
	resolveCodexSearchUrl,
} from "./shared/codex-http/urls.ts";
import { WorkerDefinitions } from "./worker-definitions.ts";

/** Where the searches run, as the provider that signs them in decides (see `authorizeSearch`). */
export type SearchAuthorization =
	/** An OpenAI Codex provider (ChatGPT Plus/Pro): the Codex search route at chatgpt.com. */
	| {
			readonly kind: "codex";
			readonly token: string;
			readonly accountId: string;
			readonly searchUrl: string;
			readonly providerId: string;
			readonly model: string;
	  }
	/** An OpenAI provider (Sign in with ChatGPT, or an API key): hosted `web_search` on the
	 * OpenAI Responses API at api.openai.com — the only route this sign-in reaches. */
	| {
			readonly kind: "openai";
			readonly token: string;
			/** Extra headers the provider's configuration sets (never its key). */
			readonly headers: Readonly<Record<string, string>>;
			readonly responsesUrl: string;
			readonly providerId: string;
			readonly model: string;
	  };

/** The official OpenAI Responses endpoint. A Sign in with ChatGPT token is bound to it. */
const OPENAI_RESPONSES_URL = "https://api.openai.com/v1/responses";

/**
 * Which model provider signs the searches in, and how.
 *
 * The OpenAI Codex provider (ChatGPT Plus/Pro) is used first — its search route searches, searches
 * images and opens pages. An OpenAI provider is the fallback: signed in with ChatGPT ("Sign in with
 * ChatGPT") its token only reaches api.openai.com, where a hosted `web_search` runs the search.
 */
export async function authorizeSearch(
	held: readonly InterfaceHeld<typeof ModelProvider>[],
	api: ToolExecutionApi,
	context: Context,
	modelId: string,
	workspace: string,
): Promise<SearchAuthorization> {
	const current = (await api.agent(context)).model?.provider;
	// Pi Roam reports a sign-in made from the app with `method: "api_key"` in `info` (the Codex
	// provider has no API-key flow), so decide by provider type, not by `method`.
	const providers = held.filter(
		(item) =>
			item.granted.has("use") &&
			item.ref.state.value.kind === "live" &&
			(item.ref.info.value.providerType === "openai-codex" ||
				item.ref.info.value.providerType === "openai"),
	);
	const target =
		providers.find((item) => item.thing === current) ??
		providers.find(
			(item) => item.ref.info.value.providerType === "openai-codex",
		) ??
		providers[0];
	const use = target && withTicks(target.ref, "use");
	if (!use)
		throw new Error(
			"Connect an OpenAI Codex or OpenAI provider in Settings.",
		);
	// Pi Roam 1.10's configured providers answer `authorize` only for a model and the revision
	// of its definition; the worker's definitions pair gives both.
	let bound: Awaited<ReturnType<typeof definitionOf>>;
	try {
		bound = await definitionOf(
			target.thing,
			modelId,
			workspace as WorkspaceId,
			context,
		);
	} catch (error) {
		context.abortSignal?.throwIfAborted();
		const why = error instanceof Error ? error.message : String(error);
		throw new Error(
			`The provider does not offer the search model "${modelId}". Choose another Search model in Settings. [${why.replace(/[A-Za-z0-9_.-]{24,}/g, "[redacted]")}]`,
		);
	}
	let authorization;
	try {
		authorization =
			bound.kind === "bound"
				? await use.authorize(
						{ model: modelId as ModelId, revision: bound.revision },
						context,
					)
				: await use.authorize({}, context);
	} catch (error) {
		context.abortSignal?.throwIfAborted();
		const why = error instanceof Error ? error.message : String(error);
		throw new Error(
			"Provider authorization failed. Check the provider in Settings. [" +
				why.replace(/[A-Za-z0-9_.-]{24,}/g, "[redacted]") +
				"]",
		);
	}
	const { auth } = authorization;
	const token = auth.apiKey || bearerToken(auth.headers);
	if (!token)
		throw new Error("Missing sign-in token. Sign in again in Settings.");
	if (target.ref.info.value.providerType === "openai-codex") {
		const accountId = accountIdFromAuth(token, auth.headers);
		if (!accountId)
			throw new Error(
				"Missing ChatGPT account ID. Sign in again in Settings.",
			);
		return {
			kind: "codex",
			token,
			accountId,
			searchUrl: resolveCodexSearchUrl(
				resolveCodexApiProviderBaseUrl(auth.baseUrl),
			),
			providerId: target.thing,
			model: modelId,
		};
	}
	const headers: Record<string, string> = {};
	for (const [name, value] of Object.entries(auth.headers ?? {})) {
		if (typeof value !== "string" || !value.trim()) continue;
		const lower = name.toLowerCase();
		// The key always goes in the Authorization header this plugin sets itself.
		if (
			lower === "authorization" ||
			lower === "host" ||
			lower === "content-length" ||
			lower === "cookie"
		)
			continue;
		headers[name] = value;
	}
	return {
		kind: "openai",
		token,
		headers,
		responsesUrl: OPENAI_RESPONSES_URL,
		providerId: target.thing,
		model: modelId,
	};
}

async function definitionOf(
	provider: string,
	model: string,
	workspace: WorkspaceId,
	context: Context,
) {
	return chord(
		(ctx) =>
			ctx
				.get(WorkerDefinitions, { workspace })
				.then((defs) =>
					defs.definition!(
						{ provider: provider as ProviderId, model: model as ModelId },
						ctx,
					),
				),
		context,
	);
}
