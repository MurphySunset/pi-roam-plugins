import { readFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

function loadPrompt(filename: string) {
  return readFileSync(new URL(filename, import.meta.url), "utf8")
    .replace(/^<!--[\s\S]*?-->\s*/, "").trim();
}

// Codex bundled prompts: https://github.com/openai/codex/blob/main/codex-rs/models-manager/models.json
// Match models[].slug and compare model_messages.instructions_template with the
// revision in each prompt's header. Check Luna separately: Pi reuses Sol's adaptation.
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
