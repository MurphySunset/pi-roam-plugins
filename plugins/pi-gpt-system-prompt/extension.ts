import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { guidance } from "./guidance.ts";

export default function (pi: ExtensionAPI) {
  pi.on("before_agent_start", (event, ctx) => {
    const prompt = guidance(ctx.model?.id);
    if (prompt) {
      event.systemPromptOptions.sections["codex_working_guidance"] = prompt;
    }
  });
}
