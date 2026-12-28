# Changelog

## [0.2.0]

- **Works with an OpenAI provider as well as an OpenAI Codex provider.** The provider is picked among
  those held with `Use`: the conversation's own when it is one of them, else an OpenAI Codex provider,
  else an OpenAI provider.
  - **OpenAI Codex** (ChatGPT Plus/Pro): unchanged — the Codex search route
    (`chatgpt.com/backend-api/codex/alpha/search`) runs `search_query`, `image_query`, `open`, `click`
    and `find`.
  - **OpenAI** (Sign in with ChatGPT, or an OpenAI API key): its credential only reaches
    `api.openai.com`, so the plugin runs the hosted `web_search` tool on the Responses API
    (`https://api.openai.com/v1/responses`, streamed). `search_query` works with `recency`, `domains`,
    `response_length` and `settings.search_context_size`; answers come with their sources (OpenAI's
    `utm_source=openai` removed). `image_query`, `open`, `click` and `find` answer with an error that
    names the OpenAI Codex provider they need.
  - `shared/openai-search.ts` holds the Responses API request, stream parsing (answer text, sources
    from `web_search_call.action.sources` and `url_citation` annotations, stream errors) and the
    same result shape as the Codex route (`output_text`, `search_results`).
  - Provider error messages no longer mention Codex alone.

## [0.1.0+mourey.1]

- **Adaptation for Pi Roam 1.10.** Based on `@howaboua/pi-roam-codex-web-run` 0.1.0
  (`IgorWarzocha/howaboua-agent-stuff`, folder `roam/plugins/codex-web-run`, commit
  `7e6ebccb296a896c1906d580007b93c857f3449d`).

  - `peerDependencies` admits `@earendil-works/pi-roam ^1.10.0` (upstream required `^1.11.0`).
    The code typechecks against 1.10.0 unchanged.
  - Plugin renamed `howaboua.web` → `mourey.codexrun` so it can coexist with the upstream package.
  - `tsconfig.json` added, as in the upstream repository, so `pi-roam plugin check` reports no warnings.
  - The `tool-presentation` contribution is removed (undeclared registry without the upstream PCC
    plugin).
  - The OpenAI Codex provider is picked by provider type alone: Pi Roam 1.10 reports an in-app Codex
    sign-in with `method: "api_key"`. A real API key still fails with "Missing ChatGPT account ID".
  - In Pi Roam 1.10 a configured provider's `authorize` wants the model and its definition's revision;
    `worker-definitions.ts` redeclares the providers plugin's `WorkerDefinitions` remote (not exported
    publicly in 1.10) to read both, and the model's OAuth authorization asks for that pair.
  - Authorization failures show the provider's message with long tokens redacted.

## [0.1.0]

- **First release.** Web search through Codex, for any model.

  - Search the web and images, open pages, follow links and find text in them, with sources you can check.
