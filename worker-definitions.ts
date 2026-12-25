// The providers plugin's `WorkerDefinitions` remote (its own.ts), redeclared here so this plugin can
// ask for a model's definition with the revision its provider's `authorize` wants on Pi Roam 1.10.
// Pi Roam 1.10's public providers contract does not export it; the declaration below is copied
// from @earendil-works/pi-roam 1.10.0 (plugins/providers/own.ts, `WorkerDefinitions`) and must
// stay identical for the server to serve it.
import {
	lit,
	method,
	obj,
	plugin,
	Server,
	str,
	union,
	unknown,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ModelId, ProviderId } from "@earendil-works/pi-roam/v1/providers";

const providersPlugin = plugin("pi.providers");

export const WorkerDefinitions = providersPlugin.remote("worker-definitions", {
	version: 1,
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		definition: method(
			obj({ provider: ProviderId, model: ModelId }),
			union([
				obj({ kind: lit("bound"), definition: unknown(), revision: str() }),
				obj({ kind: lit("plain"), definition: unknown() }),
			]),
		),
	},
	ticks: { worker: { gives: ["definition"] } },
});
