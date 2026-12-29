# Sessions temporaires

Des sessions qui s'effacent d'elles-mêmes : une session marquée temporaire est supprimée, transcript compris, dès que ses heures sont écoulées — 12 heures par défaut.

## Ce qu'il fait

- Une **marque** (`mourey.temp-sessions.mark`) vit dans la place qu'elle marque et dit quand celle-ci part (`expiresAt`, `markedAt`, `hours`).
- Le serveur **balaie** toutes les minutes : chaque marque dont l'heure est passée voit sa place supprimée (avec son transcript), et sa marque part avec elle. Un passage quelques secondes après le démarrage rattrape ce qui est expiré pendant que le Pi était éteint.
- La place marquée est supprimée par le Move de son parent, comme n'importe quelle suppression de place : rien n'est contourné. Avant de supprimer, le serveur revérifie l’échéance et que la marque est toujours dans la session d’origine. Une session archivée ne sera supprimée qu’après sa restauration.

## Les outils des agents

- `mourey__temp_sessions__mark__make({ workspace?, hours? })` — marque une session temporaire. `workspace` omis : la session de l'agent. 12 h par défaut, 1 h minimum, 30 jours maximum. Répond `{ mark, expiresAt }`.
- `mourey__temp_sessions__mark__extend({ mark, hours })` — repousse la fin de `hours` heures à partir de maintenant. Répond `{ expiresAt }`.
- `mourey__temp_sessions__mark__cancel({ mark })` — supprime la marque : la place et tout ce qu'elle contient restent. Répond `{ cancelled }`.

## L'utiliser

- **À la création** : avec le correctif local Pi Roam 1.10.0, cochez **« Session temporaire · 12 h »** sous le choix du projet, avant le premier message.

- **Avec un agent** (le chemin le plus court) : dans la session, demander « marque cette session comme temporaire pour 12 h » ; « prolonge de 2 h » ; « annule ». L'agent appelle les outils ci-dessus.
- **Dans l'interface** : sur une place (une session), ouvrir ses **Paramètres**, section **« Éléments »**, bouton **« Créer ici »** : la feuille offre **« Session temporaire »**, recommandée en premier sur une session. Sans formulaire, la marque est créée aussitôt pour 12 h ; on la renomme sur place.
- **Voir et gérer** : la place porte la chose « Session temporaire » ; sa page dit quand elle part, pour combien d'heures, et propose « Prolonger » (12 h de plus) à qui a la tick Gérer. Annuler = supprimer la chose (ses Paramètres offrent « Supprimer »), ou l'outil `…__cancel`.

## Voir et gérer

La marque a sa vue (« Session temporaire ») : quand la place part, pour combien d'heures elle a été marquée, et un bouton « Prolonger » (12 h de plus) pour qui a la tick Gérer.

## Tester

Les tests tournent sur un Node ≥ 26.15.1 (celui de l'install de Pi Roam) :

```sh
node --disable-warning=ExperimentalWarning \
  --import @earendil-works/pi-roam/v1/testing/register \
  --test --test-timeout=120000 "test/*.test.ts"

# les pages, sur des stand-ins (jsdom, pas de navigateur)
node --disable-warning=ExperimentalWarning \
  --import @earendil-works/pi-roam/v1/testing/page \
  --test --test-timeout=120000 --test-force-exit "test/*.test.tsx"
```

Ils couvrent la ligne de la marque (écriture à la fabrication, `extend`, suppression avec la chose), le balayage (une place partie, une place laissée, un passage sans rien à faire), ce que font les outils des agents, la vue de la marque sur page stand-in, et ce que la feuille d'ajout d'une place offre.

## Développer

```sh
npm install --ignore-scripts
npm run format
npm run check
```