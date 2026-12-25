# Changelog

## [0.1.0+mourey.1]

- **Adaptation for Pi Roam 1.10.** Based on `@howaboua/pi-roam-codex-web-run` 0.1.0
  (`IgorWarzocha/howaboua-agent-stuff`, folder `roam/plugins/codex-web-run`, commit
  `7e6ebccb296a896c1906d580007b93c857f3449d`).

  - `peerDependencies` admits `@earendil-works/pi-roam ^1.10.0` (upstream required `^1.11.0`).
    The code typechecks against 1.10.0 unchanged.
  - Plugin renamed `howaboua.web` → `mourey.codexrun` so it can coexist with the upstream package.
  - `tsconfig.json` added, as in the upstream repository, so `pi-roam plugin check` reports no warnings.
  - The `tool-presentation` registry token is now owned by this plugin instead of `howaboua.pcc`;
    without the upstream PCC plugin it stays an inert contribution, as before.

## [0.1.0]

- **First release.** Web search through Codex, for any model.

  - Search the web and images, open pages, follow links and find text in them, with sources you can check.
