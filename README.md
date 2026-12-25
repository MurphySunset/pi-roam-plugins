# Codex Web Run

Web search through Codex, for any model. The agent searches the web and images, opens pages, follows links and finds
text in them. One tool, `mourey__codexrun__settings__run` in code mode.

This is a standalone adaptation of [Codex Web Run](https://github.com/IgorWarzocha/howaboua-agent-stuff/tree/main/roam/plugins/codex-web-run)
by Igor Warzocha (`howaboua.web` 0.1.0) for **Pi Roam 1.10**: MIT licence, original code kept as is, only the points
listed below changed.

## What it does

- Works whatever model the conversation uses: the search runs on a Codex model of your choice through your ChatGPT
  subscription, using the OpenAI Codex sign-in already connected in Pi Roam. It counts towards your ChatGPT
  subscription.
- Commands: `search_query` (web search), `image_query` (image search), `open` (open a result or a URL), `click`
  (follow a link in a page), `find` (find text in a page). Results come with sources you can check.

## Requirements

- Pi Roam 1.10 or later.
- An OpenAI Codex model provider connected in Pi Roam (OAuth sign-in), with `Use` granted to the agent.
- The search model (default `gpt-6-luna`) must be available to your account. Change it in the plugin's settings.

## Install

On each machine, in Pi Roam (Plugins → Add plugin, or the CLI with the Pi's own Node):

```sh
pi-roam plugin install https://github.com/MurphySunset/pi-codex-websearch
```

Then open **Settings → Agent tools → Codex Web Run** (`mourey.codexrun.settings`) at Global or in a workspace,
add it from the New menu and pick the search model. Its `enabled` switch turns the tool on or off there.

## Data and network

The plugin sends its search requests to `https://chatgpt.com/backend-api/codex/alpha/search` (the ChatGPT backend
route Codex itself uses), authenticated with the Codex provider's OAuth token. Redirects are limited to ChatGPT, and
response cookies are kept in memory for `chatgpt.com` only. No other host is contacted, and nothing is sent anywhere
else.

Send only public queries: the query text and any URLs you ask to open leave the machine for ChatGPT.

## Differences from the original 0.1.0

- `peerDependencies` admits `@earendil-works/pi-roam ^1.10.0` (upstream requires `^1.11.0`). The code typechecks
  against 1.10.0 unchanged.
- Plugin name `howaboua.web` → `mourey.codexrun`, so it can coexist with the original package.
- `tsconfig.json` added, so `pi-roam plugin check` reports no warnings.
- The upstream PCC `tool-presentation` contribution is removed (it named a registry only the PCC plugin
  declares, and without that plugin it did nothing).
- A Codex sign-in made in the Pi Roam 1.10 app is reported with `method: "api_key"` in `info`, so the
  provider is picked by its type (`openai-codex`) instead of requiring `method: "oauth"`; a real API key is
  still refused below because it carries no ChatGPT account id.
- Pi Roam 1.10's configured providers answer `authorize` only for a model and the revision of its
  definition. The tool reads both from the providers plugin's `WorkerDefinitions` remote, redeclared in
  `worker-definitions.ts` exactly as in Pi Roam 1.10.0 (`plugins/providers/own.ts`), because that contract
  is not publicly exported in 1.10. **Keep this file in step with Pi Roam's providers plugin** when you
  move off 1.10.0; on 1.11, upstream's `authorize({})` is enough and this file can go.
- The authorization error keeps the provider's own message with long tokens redacted, to make a refused
  sign-in or an unknown search model easy to diagnose.

Everything else is the original code, unchanged.

## License and attribution

MIT. Original work Copyright (c) 2026 Igor Warzocha
([howaboua-agent-stuff](https://github.com/IgorWarzocha/howaboua-agent-stuff), `roam/plugins/codex-web-run`, commit
`7e6ebccb296a896c1906d580007b93c857f3449d`). See [LICENSE](LICENSE).
