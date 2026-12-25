import { type Context, withTicks } from "@earendil-works/pi-roam/v1";
import type { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import type { ToolExecutionApi } from "@earendil-works/pi-roam/v1/worker";
import type { InterfaceHeld } from "@earendil-works/pi-roam/v1/worker/harness";

import { accountIdFromAuth, bearerToken } from "./shared/codex-http/auth.ts";
import {
	resolveCodexApiProviderBaseUrl,
	resolveCodexSearchUrl,
} from "./shared/codex-http/urls.ts";

export async function authorizeCodex(
	held: readonly InterfaceHeld<typeof ModelProvider>[],
	api: ToolExecutionApi,
	context: Context,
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
		providers.find((item) => item.thing === current) ??
		providers.find(
			(item) => item.kind === "howaboua.openai-responses.provider",
		) ??
		providers[0];
	const use = target && withTicks(target.ref, "use");
	if (!use) throw new Error("Connect an OpenAI Codex provider in Settings.");
	let authorization;
	try {
		authorization = await use.authorize({}, context);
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
