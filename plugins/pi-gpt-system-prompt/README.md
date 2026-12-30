# GPT System Prompt

Adds one `codex_working_guidance` section to Pi CLI and Pi Roam for exact model IDs `gpt-6-luna`, `gpt-6.1-terra`, `gpt-6.2-sol` and `gpt-6.3-astra`. Other models get no section. Roam checks the active conversation's model on each request. No tools, settings or network access are added.

Install with `pi install git:github.com/MurphySunset/pi-gpt-system-prompt` (Pi CLI) or `pi-roam plugin install git:github.com/MurphySunset/pi-gpt-system-prompt` (Pi Roam 1.10). Use only one copy per host. For a CLI trial use `pi -ne -e ./extension.ts`.

## Updating

Compare `model_messages.instructions_template` in [OpenAI Codex](https://github.com/openai/codex/blob/main/codex-rs/models-manager/models.json) with the revision in each Markdown header. Adapt tool references to Pi. Edit the Markdown files, run `npm run generate`, then `npm test` and `pi-roam plugin check .`. Commit `guidance.ts` too: both hosts use that generated module so bundled workers don't need local Markdown files. Reload Pi CLI or apply changed plugins in Roam.

## License

Plugin code: MIT. The adapted OpenAI Codex instructions in `prompt-*.md` and their generated copies in `guidance.ts` retain the [Apache 2.0 license](LICENSE-Apache-2.0). The Markdown headers identify the upstream revisions and adaptations.
