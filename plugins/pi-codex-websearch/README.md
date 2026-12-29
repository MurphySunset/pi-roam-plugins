# Codex Web Search

Web search through your OpenAI sign-in, for any model. With an OpenAI Codex provider the agent searches the web and
images, opens pages, follows links and finds text in them. With an OpenAI provider (Sign in with ChatGPT, or an API
key) it runs hosted web search on the Responses API and opens the pages it finds. One tool,
`mourey__codexrun__settings__run` in code mode.

This is a standalone adaptation of [Codex Web Run](https://github.com/IgorWarzocha/howaboua-agent-stuff/tree/main/roam/plugins/codex-web-run)
by Igor Warzocha (`howaboua.web` 0.1.0) for **Pi Roam 1.10**: MIT licence, original code kept as is, only the points
listed below changed.

## What it does

- Works whatever model the conversation uses: the search runs on a model of your choice (default `gpt-6-luna`),
  through the OpenAI sign-in already connected in Pi Roam. It counts towards your ChatGPT subscription or OpenAI API
  account.
- Two routes, picked by the model provider held with `Use`:
  - **OpenAI Codex provider** (ChatGPT Plus/Pro; preferred when both exist): the Codex search route at
    `chatgpt.com`. Commands: `search_query` (web search), `image_query` (image search), `open` (open a result or a
    URL), `click` (follow a link in a page), `find` (find text in a page).
  - **OpenAI provider** (Sign in with ChatGPT, or an OpenAI API key): hosted `web_search` on the OpenAI Responses API
    at `api.openai.com` for `search_query` (`q`, `recency`, `domains`, `response_length`,
    `settings.search_context_size`), then page navigation done by the plugin itself: `open` fetches a result URL
    into numbered text lines and a numbered list of its links, `click` follows one of those links by id, and `find`
    searches a page's text for a pattern (case-insensitive). `image_query` answers with an error saying it needs an
    OpenAI Codex provider. Pages are fetched as public `http(s)` addresses only: local, private and link-local
    addresses are refused, at most 5 redirects are followed (each checked again), responses are capped at 2 MB and
    20 s, and only HTML, plain text, JSON and XML are read; the last 16 fetched pages are kept in the worker's memory
    for `click` and `find`.
- Results come with sources you can check.

## Requirements

- Pi Roam 1.10 or later.
- An OpenAI Codex or OpenAI model provider connected in Pi Roam, with `Use` granted to the agent.
- The search model (default `gpt-6-luna`) must be available to that provider's account. Change it in the plugin's
  settings.

## Install

On each machine, in Pi Roam (Plugins → Add plugin, or the CLI with the Pi's own Node):

```sh
pi-roam plugin install https://github.com/MurphySunset/pi-codex-websearch
```

Then open **Settings → Agent tools → Codex Web Search** (`mourey.codexrun.settings`) at Global or in a workspace,
add it from the New menu and pick the search model. Its `enabled` switch turns the tool on or off there.

## Data and network

- Through an OpenAI Codex provider, the plugin sends its search requests to
  `https://chatgpt.com/backend-api/codex/alpha/search` (the ChatGPT backend route Codex itself uses), authenticated
  with the Codex provider's OAuth token. Redirects are limited to ChatGPT, and response cookies are kept in memory for
  `chatgpt.com` only.
- Through an OpenAI provider, it sends them to `https://api.openai.com/v1/responses` with the provider's credential
  as `Authorization: Bearer` and the hosted `web_search` tool. A redirect never replays the request body or the
  credential to another origin.
- Page navigation (open, click, find) in OpenAI mode fetches the pages themselves from this machine, with no
  credential attached; only public addresses are contacted.

No other host is contacted, and nothing is sent anywhere else.

Send only public queries: the query text, the sources asked for and the pages opened leave the machine for OpenAI
and the sites fetched.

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
