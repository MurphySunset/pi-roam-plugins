# Roam Auto Name

Plugin Pi Roam `roam.autoname` : nomme automatiquement les sessions et permet de régénérer leur titre avec le modèle de votre choix.

- **Génération automatique** : au premier message d'une personne dans une session, le plugin demande un titre court au modèle configuré (une seule fois par session).
- **Régénération à la demande** : clic droit sur une session dans la barre latérale Coding → « Auto rename ». Le plugin relit la conversation (8 000 caractères maximum) et remplace le titre.
- **Choix du modèle** : **Pi Settings → Auto rename** (réservé au propriétaire du Pi). Le sélecteur de modèle natif permet de choisir le fournisseur, le modèle et le niveau de réflexion. Ce modèle sert à la génération automatique et à la régénération ; le réglage est global à ce Pi.
- Les titres suivent la langue de la conversation. La régénération manuelle remplace le titre courant, y compris un titre choisi à la main ; la génération automatique ne touche pas à un titre modifié à la main.
- **OpenAI Codex** : sélectionnez votre connexion `openai-codex` dans le même sélecteur. Le worker utilise le fournisseur Pi Roam et son autorisation pour le modèle choisi, sans clé supplémentaire ni processus externe.

La version 0.2.0 utilise le contrat interne `pi.providers.worker-definitions` v1 pour obtenir la révision exigée par les fournisseurs configurés. Testé avec Pi Roam 1.11 et 1.12 ; vérifier ce contrat lors des mises à jour de Pi Roam.

## Installation

Depuis GitHub :

```sh
pi-roam plugin install git:github.com/MurphySunset/pi-roam-autoname
```

Le dépôt racine est le plugin lui-même (pas de monorepo).

## Origine et licence

Code repris de [`haytham818/pi-roam-plugins`](https://github.com/haytham818/pi-roam-plugins), paquet `packages/roam-autoname`, commit `1a7f8e49a8570a3520e4a4f3f20f766bd29d1c5c` — licence MIT, Copyright (c) 2026 haytham. Voir [`LICENSE`](LICENSE).

## Développement

Node.js >= 26.15.1 (comme Pi Roam).

```sh
npm install --ignore-scripts
npm run check
npm test
npm run test:page
```
