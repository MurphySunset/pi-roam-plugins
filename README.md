# Pi Roam plugins

Douze plugins pour [Pi Roam](https://github.com/earendil-works/pi), testés avec la version 1.12.0.

```sh
pi-roam plugin install git:github.com/MurphySunset/pi-roam-plugins@main
```

Une seule installation pour les douze plugins. Retire d’abord les copies individuelles portant le même identifiant.

| Plugin | Fonction |
|---|---|
| [Alerts](plugins/local.alerts) | Notifications web et mobile |
| [Codex Web Search](plugins/pi-codex-websearch) | Recherche web et images |
| [Codex ImageGen](plugins/pi-codex-imagegen) | Création et retouche d’images |
| [Inline Media](plugins/pi-inline-media) | Aperçu des images locales dans les réponses |
| [GPT System Prompt](plugins/pi-gpt-system-prompt) | Instructions adaptées au modèle GPT |
| [Auto Name](plugins/pi-roam-autoname) | Titres de conversations automatiques |
| [Subscriptions](community/rcarmo.subscriptions) · [Rui Carmo](https://github.com/rcarmo/pi-roam-plugins/tree/main/plugins/subscriptions) | Quotas des comptes Pi Roam pour les propriétaires |
| [Temp Sessions](plugins/pi-temp-sessions) | Sessions temporaires supprimées après 12 h |
| [Model Filter](plugins/pi-model-filter) | Favoris dans le sélecteur de modèles |
| [WooCommerce](plugins/pi-woocommerce) | Gestion WooCommerce avec journal et confirmation des opérations sensibles par demande native, désactivé par défaut |
| [Kwisatz](plugins/pi-kwisatz) | Consultation en lecture seule de la base Kwisatz par le pont local ou LAN, désactivé par défaut |
| [Themes](community/rcarmo.themes) · [Rui Carmo](https://github.com/rcarmo/pi-roam-plugins/tree/main/plugins/themes) | 56 palettes, désactivé par défaut |

Pour les quotas : `pi-roam plugin on rcarmo.subscriptions`, puis **Your preferences → Subscriptions**. Remplace `mourey.subscriptions-quota` sans nécessiter de connexion à Pi CLI.

Pour activer les thèmes : `pi-roam plugin on rcarmo.themes`, puis **Your preferences → Themes**.

Les plugins tiers de [community.json](community.json) sont vérifiés chaque jour. Les mises à jour passent par une pull request, sans déploiement automatique. [Révisions importées](community.lock.json) · [Licences des palettes](community/rcarmo.themes/THIRD_PARTY_LICENSES.txt).

**Licence :** [MIT](LICENSE). Les [textes adaptés de Codex](plugins/pi-gpt-system-prompt/README.md#license) restent sous Apache 2.0.
