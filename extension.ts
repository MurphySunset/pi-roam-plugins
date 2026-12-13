import { readFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

function loadPrompt(filename: string) {
  return readFileSync(new URL(filename, import.meta.url), "utf8")
    .replace(/^<!--[\s\S]*?-->\s*/, "").trim();
}

const sol = loadPrompt("./prompt-sol.md");
const prompts = new Map([
  ["gpt-6.2-sol", sol],
  ["gpt-6-luna", sol],
  ["gpt-6.3-astra", loadPrompt("./prompt-astra.md")],
]);

export default function (pi: ExtensionAPI) {
  pi.on("before_agent_start", (event, ctx) => {
    const prompt = prompts.get(ctx.model?.id ?? "");
    if (prompt) {
      event.systemPromptOptions.sections["codex_working_guidance"] = prompt;
    }
  });
}
