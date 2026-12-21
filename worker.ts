import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { defineExtension } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { guidancePlugin } from "./plugin.ts";
import { guidance } from "./guidance.ts";

export default defineFacet((host) => {
  contribute(host, guidancePlugin.id("guidance"), (part) => {
    part.contribute(HarnessPlugins, [
      defineExtension({
        name: guidancePlugin.id("agent"),
        sections: [{
          key: "codex_working_guidance",
          render: ({ agent }) => guidance(agent.model?.modelId),
        }],
      }),
    ]);
  });
});
