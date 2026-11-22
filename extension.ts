import { readFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const prompt = readFileSync(new URL("./prompt-sol.md", import.meta.url), "utf8")
  .replace(/^<!--[^\n]*-->\s*/, "").trim();

export default function (pi: ExtensionAPI) {
  pi.on("before_agent_start", (event, ctx) => {
    const id = ctx.model?.id;
    if (id === "gpt-6.2-sol" || id === "gpt-6-luna") {
      event.systemPromptOptions.sections["codex_working_guidance"] = prompt;
    }
  });
}
