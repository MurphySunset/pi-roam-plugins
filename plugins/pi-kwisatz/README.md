# Kwisatz

Consultation en lecture seule de la base Kwisatz par le pont local, sans SQL libre. Désactivé par défaut à la première installation.

## Mise en service

1. Activer `mourey.kwisatz` (`pi-roam plugin on mourey.kwisatz`). Le pont Kwisatz doit être installé et démarré séparément sur la machine Windows qui porte la base DBISAM.
2. Créer un objet Kwisatz dans l’**espace équipe** concerné (Settings → + New → Kwisatz), **pas à Global** par défaut : l’objet et ses droits restent ainsi limités à l’équipe et aux sessions qui y vivent. Un objet peut aussi être créé au-dessus de plusieurs équipes si nécessaire.
3. Dans la vue Kwisatz, le propriétaire choisit la destination :
   - **Relais local** (mode par défaut) : `http://127.0.0.1:17841/rpc`, le pont local du même poste.
   - **Relais LAN** : `https://<IP LAN privée>:17842/rpc/` (slash final imposé), pour un autre Pi Roam local sur le même réseau privé. L’IP doit être une IPv4 privée RFC1918 canonique explicite (`10.x`, `172.16–31.x` ou `192.168.x`) ; aucune autre adresse, aucun nom, aucune redirection et aucune exception TLS ne sont acceptés. Le certificat du pont doit porter cette IP dans son SAN et être émis par la CA interne approuvée par le poste.
4. Saisir le jeton de la destination (43 à 512 caractères base64url) puis « Tester et enregistrer dans le coffre ». Le serveur appelle d’abord `status` sur la destination choisie avec le jeton candidat : si le pont répond `UNAUTHORIZED` ou si le pont est injoignable/occupé (`OFFLINE`, `TIMEOUT`, etc.), la configuration est refusée et l’ancien couple destination + jeton reste intact. **Si le pont n’est pas encore démarré ou connecté, l’enregistrement est donc refusé** : démarrer le pont, puis réessayer.
5. Chaque destination a son propre jeton : `API_TOKEN` pour le relais local, `LAN_TOKEN` pour le relais LAN, tous deux distincts des autres secrets du pont. Changer de destination ou de jeton crée un nouveau secret dans le coffre `pi.secrets`, bascule la destination et sa référence de jeton dans une seule valeur atomique, puis retire l’ancien secret : un jeton n’est jamais réutilisé pour une autre destination et un mauvais relais ne peut pas recevoir le jeton de l’autre.

Le pont n’expose jamais `/rpc` sur Internet : le relais LAN est une écoute HTTPS optionnelle et désactivée par défaut sur le pont, avec liste d’adresses client et pare-feu IP explicites côté pont. Ce plugin ne modifie ni certificats, ni service, ni pare-feu, ni ACL système.

## Vue

La vue Kwisatz montre l’état de la configuration, le choix de destination (local ou LAN), l’IP LAN si nécessaire, le formulaire du jeton (propriétaire), le bouton « Tester la connexion » et le journal repliable des 200 derniers événements. Le journal ne contient que l’horodatage UTC, le nom de l’opération et le code de résultat (`OK` ou code d’erreur) : jamais de jeton, d’IP, de table, de paramètre, de résultat ni de donnée personnelle.

## Droits

- `read` (status, tables, describe, query ; état configuré, destination et IP) : `{ people: editor, agents: participant }`. L’agent d’une session tient Participant de sa seule session pour un objet qui vit au-dessus d’elle ; une personne a besoin d’Editor sur l’objet ou à l’endroit où il vit.
- `review` (journal) : Editor, personnes seulement.
- `setup` (tester et enregistrer la destination et le jeton) : Admin, et le serveur exige en plus le propriétaire. Aucun droit d’écriture sur la base Kwisatz n’existe.

## Outils

Les outils sont dans l’espace de noms `mourey__kwisatz__connection__*` et chaque appel exige `connection` (identifiant de l’objet `mourey.kwisatz.connection`). Réponse structurée : `{ "ok": true, "data": ... }` ou `{ "ok": false, "error": "<CODE>" }` avec un code parmi `OFFLINE`, `BUSY`, `TIMEOUT`, `INVALID`, `FORBIDDEN`, `DB_ERROR`, `TOO_LARGE`, `UNAUTHORIZED`, `INTERNAL`, sans texte libre du pont.

- `status` : `{connected, database, version}`.
- `tables` : `{tables}` (liste blanche du pont).
- `describe` : `{table, columns}` pour une table autorisée.
- `query` : `{columns, rows, truncated}`. `columns` 1 à 24 identifiants ASCII (`[A-Za-z_][A-Za-z0-9_]{0,63}`), `filters` 0 à 8 combinés en ET (`column`, `op` parmi `=`, `!=`, `>`, `>=`, `<`, `<=`, `like`, `value` texte ≤ 256, nombre fini ou booléen), `orderBy` 0 à 2 (`column`, `direction` `asc` ou `desc`), `limit` entier 1 à 200 (défaut 50). Les cellules sont des scalaires (texte, nombre, booléen ou `null`).

Une seule requête à la fois, sans réessai automatique : une seconde requête pendant qu’une autre est en vol répond `BUSY`. Délais : ODBC 8 s, pont 12 s, plugin 15 s. Corps HTTP limité à 16 Kio, réponse lue jusqu’à 512 Kio (au-delà : `TOO_LARGE`). Aucune requête, aucun résultat et aucun secret n’est journalisé côté serveur.

Instructions métier et limites d’usage : voir [docs/kwisatz.md](docs/kwisatz.md). La skill `kwisatz` existante reste la référence pour les exports, les codes anniversaire et les imports ASC ; ce plugin ne la modifie pas et n’ajoute aucune écriture.

## Tests hors ligne

Node 26, après installation des dépendances de développement (`npm install --ignore-scripts`) dans ce dossier :

```sh
npm test
npm run test:client
```

`npm run test:client` teste le client HTTP seul (fetch simulé, sans charger Pi). `npm test` ajoute les tests serveur (coffre et HTTP simulés) et la vérification des outils. Aucun test n’utilise de vraie base, de vrai jeton, de vrai certificat ni d’accès réseau.
