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

export async function authorizeCodex(
	held: readonly InterfaceHeld<typeof ModelProvider>[],
	api: ToolExecutionApi,
	context: Context,
	modelId: string,
	workspace: string,
) {
	const current = (await api.agent(context)).model?.provider;
	// Pi Roam 1.10 reports an OpenAI Codex sign-in made from the app with `method: "api_key"` in
	// `info` (the provider has no API-key flow; its only sign-in is the ChatGPT OAuth one), so
	// decide by provider type, not by `method`; `accountIdFromAuth` below rejects a real API key.
	const providers = held.filter(
		(item) =>
			item.granted.has("use") &&
			item.ref.state.value.kind === "live" &&
			item.ref.info.value.providerType === "openai-codex",
	);
	const target =
		providers.find((item) => item.thing === current) ?? providers[0];
	const use = target && withTicks(target.ref, "use");
	if (!use) throw new Error("Connect an OpenAI Codex provider in Settings.");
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
			`The Codex provider does not offer the search model "${modelId}". Choose another Search model in Settings. [${why.replace(/[A-Za-z0-9_.-]{24,}/g, "[redacted]")}]`,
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
			"Codex authorization failed. Check the provider in Settings. [" +
				why.replace(/[A-Za-z0-9_.-]{24,}/g, "[redacted]") +
				"]",
		);
	}
	const { auth } = authorization;
	const searchUrl = resolveCodexSearchUrl(
		resolveCodexApiProviderBaseUrl(auth.baseUrl),
	);
	const token = auth.apiKey || bearerToken(auth.headers);
	if (!token)
		throw new Error("Missing Codex OAuth token. Sign in again in Settings.");
	const accountId = accountIdFromAuth(token, auth.headers);
	if (!accountId)
		throw new Error("Missing ChatGPT account ID. Sign in again in Settings.");
	return { token, accountId, searchUrl, providerId: target.thing };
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
