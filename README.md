# Pi Roam — plugins personnels

Dépôt privé de référence pour le développement. `package.json` déclare les chemins Chord. Depuis la racine : `pi-roam plugin check .` avec la version de Pi Roam installée. Les dépendances de développement et les tests restent propres à chaque plugin.

| Chemin sous plugins/ | Identifiant Pi Roam | Origine |
|---|---|---|
| local.alerts | local.alerts | copie locale Windows |
| pi-codex-websearch | mourey.codexrun | MurphySunset/pi-codex-websearch |
| pi-codex-imagegen | mourey.imagegen | Igor Warzocha, adaptation Codex OAuth uniquement (MIT) |
| pi-inline-media | mourey.inline-media | Aperçus Markdown locaux, interface uniquement |
| pi-model-filter | mourey.model-filter | Favoris du sélecteur de modèles |
| pi-gpt-system-prompt | murphysunset.guidance | MurphySunset/pi-gpt-system-prompt |
| pi-roam-autoname | roam.autoname | MurphySunset/pi-roam-autoname |
| pi-subscriptions-quota/roam | mourey.subscriptions-quota | MurphySunset/pi-subscriptions-quota |
| pi-temp-sessions | mourey.temp-sessions | Projects/pi-temp-sessions |

Les quatre dépôts Git sont importés avec leur historique main. Le code CLI et Android des projets mixtes reste avec leurs sources partagées. Les workflows GitHub imbriqués ne sont pas actifs. Les liens d’installation des README importés peuvent viser les anciens dépôts.

## Déploiement

Le dépôt ne synchronise pas automatiquement les installations existantes. Ne pas ajouter le monorepo à côté des mêmes plugins individuels : Pi Roam peut refuser les identifiants en double. Avant une bascule, relever les sources et états d’activation, sauvegarder les copies locales hors des dossiers surveillés, puis remplacer les sources individuelles et contrôler les états. Ne pas modifier directement plugin-copies.
