import { withTicks, type Context } from "@earendil-works/pi-roam/v1";
import {
	type ModelProvider,
	type RequestAuth,
} from "@earendil-works/pi-roam/v1/providers";
import type { InterfaceHeld } from "@earendil-works/pi-roam/v1/worker/harness";
import {
	accountIdFromAuth,
	bearerToken,
	codexToolProviderHeaders,
} from "../shared/codex-http/auth.ts";
import { ChatGptCloudflareCookieStore } from "../shared/codex-http/cloudflare-cookies.ts";
import { resolveCodexApiProviderBaseUrl } from "../shared/codex-http/urls.ts";

const INTERNAL_HEADER_PREFIX = "x-howaboua-";

function copyCleanHeaders(
	target: Headers,
	source: Readonly<Record<string, string | null>> | undefined,
): void {
	if (!source) return;
	for (const [key, value] of Object.entries(source)) {
		if (value === null) continue;
		const lower = key.toLowerCase();
		if (lower.startsWith(INTERNAL_HEADER_PREFIX)) continue;
		if (
			lower === "authorization" ||
			lower === "chatgpt-account-id" ||
			lower === "content-type"
		)
			continue;
		target.set(key, value);
	}
}

function pickCodexProvider(
	held: readonly InterfaceHeld<typeof ModelProvider>[],
	callingProviderId: string | undefined,
): InterfaceHeld<typeof ModelProvider> | undefined {
	const isCodex = (item: InterfaceHeld<typeof ModelProvider>) =>
		item.ref.state.value.kind === "live" &&
		item.ref.info.value.providerType === "openai-codex" &&
		item.ref.info.value.method === "oauth";
	if (callingProviderId) {
		const current = held.find(
			(item) => item.thing === callingProviderId && isCodex(item),
		);
		if (current) return current;
	}
	return (
		held.find(
			(item) =>
				isCodex(item) && item.kind === "howaboua.openai-responses.provider",
		) ?? held.find((item) => isCodex(item))
	);
}

async function authorizeProvider(
	target: InterfaceHeld<typeof ModelProvider>,
	workspace: string, model: string,
	context: Parameters<
		NonNullable<InterfaceHeld<typeof ModelProvider>["ref"]["authorize"]>
	>[1],
): Promise<RequestAuth> {
	const use = withTicks(target.ref, "use");
	if (!use) {
		throw new Error(
			`Image generation provider ${target.ref.info.value.providerName} is no longer usable here.`,
		);
	}
	const bound = await definitionOf(target.thing, model, workspace as WorkspaceId, context);
	return use.authorize(bound.kind === "bound" ? {model: model as ModelId, revision: bound.revision} : {}, context);
}
export function imageProvider() {
	const cookies = new Map<string, ChatGptCloudflareCookieStore>();
	return async (
		heldProviders: readonly InterfaceHeld<typeof ModelProvider>[],
		callingProviderId: string | undefined,
		workspace: string, currentModel: string | undefined,
		callId: string,
		context: Context,
	) => {
		const target = pickCodexProvider(heldProviders, callingProviderId);
		if (!target) {
			throw new Error(
				"Connect an OpenAI Codex OAuth provider in Settings.",
			);
		}
		const auth = await authorizeProvider(target, workspace, target.thing === callingProviderId && currentModel ? currentModel : "gpt-6-luna", context);
		const token = auth.auth.apiKey ?? bearerToken(auth.auth.headers);
		if (!token) {
			throw new Error(
				"Codex OAuth token unavailable. Ask the user to check their Codex sign-in in Settings.",
			);
		}
		const accountId = accountIdFromAuth(token, auth.auth.headers);
		if (!accountId)
			throw new Error(
				"Codex account identity unavailable. Ask the user to check their Codex OAuth sign-in in Settings.",
			);
		const baseUrl = resolveCodexApiProviderBaseUrl(auth.auth.baseUrl);
		if (baseUrl !== "https://chatgpt.com/backend-api/codex") throw new Error("Only the ChatGPT Codex endpoint is allowed.");
		const key = JSON.stringify([target.thing, accountId, baseUrl]);
		const cookieStore = cookies.get(key) ?? new ChatGptCloudflareCookieStore();
		cookies.set(key, cookieStore);
		const headers = codexToolProviderHeaders({ token, accountId }, "unknown");
		headers.set("x-codex-image-turn-id", callId);
		copyCleanHeaders(headers, auth.auth.headers);
		return { baseUrl, headers, cookieStore };
	};
}
import type { WorkspaceId } from '@earendil-works/pi-roam/v1';
import type { ModelId, ProviderId } from '@earendil-works/pi-roam/v1/providers';
import { chord } from '@earendil-works/pi-roam/v1/worker';
import { WorkerDefinitions } from '../worker-definitions.ts';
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
