# WooCommerce

Connecteur REST complet pour www.cafes-querry.com (API WordPress `/wp-json/` : `wc/v3`, `wp/v2`, `cq-toolkit/v1`…).
Aucune extension WordPress. Désactivé par défaut à la première installation.

L’objet ne porte que les identifiants (dans le coffre `pi.secrets`) et l’historique des requêtes ; aucune liste blanche de
champs ni de routes : une requête passe telle qu’on la taperait sur l’API.

## Mise en service

1. `pi-roam plugin update git:github.com/MurphySunset/pi-roam-plugins@main` puis, si nécessaire, `pi-roam plugin on mourey.woocommerce`.
2. Créer un objet WooCommerce **à Global** (racine Pi), ou dans tout espace au-dessus des sessions concernées. Le tick `read` (recherche, opérations, statut) demande **Participant** aux agents, et l’agent d’une session — Editor de sa session — obtient automatiquement Participant sur un objet qui vit au-dessus d’elle (règle Pi Roam « a thing from above »). Toute session présente ou future, où qu’elle soit, peut donc gérer la boutique. Les personnes gardent Editor pour la gestion (vue, journal) : leur donner Editor sur l’objet lui-même dans Partager (pas sur Global, qui vaudrait pour tout le Pi). Ne pas donner de rôle directement aux agents d’une session une par une : une ligne de rôle directe sur `agent:S` rend cette session privée. Ne pas partager les sessions avec des tiers.
3. Dans la vue WooCommerce → Compte WordPress (propriétaire, ou Admin de l’objet), le propriétaire saisit l’identifiant du compte dédié et son mot de passe d’application (24 caractères, espaces acceptés), jamais le mot de passe de connexion. « Tester et enregistrer dans le coffre » contrôle WordPress users/me, puis la lecture des produits et commandes WooCommerce avant remplacement. Aucune écriture de test. Une paire REST WooCommerce reste utilisable sous « Autre méthode : clés API WooCommerce ». Une seule authentification active par objet. Ne pas transmettre de clé dans une conversation. Le coffre pi.secrets garde les valeurs et l’objet garde le jeton opaque. Révoquer les anciens accès dans le profil WordPress ou chez WooCommerce, y compris après suppression de l’objet. Un shell sous le compte du serveur ou un autre plugin serveur n’est pas isolé du coffre : réserver la machine à des personnes de confiance.
4. Demander à l’agent de lister les produits, puis les commandes. Pour vérifier l’écriture, utiliser un produit de test en brouillon. Une clé en lecture seule n’est pas promue lors de la mise à jour.

## Vue

La vue WooCommerce (rows natifs de la page : `RowHeading`, `RowList`, `InputRow`, `ActionRow`, `TextRow`, `RowNote`, `ErrorLine`) montre la connexion, le compte WordPress (propriétaire) et le journal des 200 dernières opérations, replié. Les demandes de confirmation n’y figurent plus : elles vivent dans la conversation et dans l’Inbox, comme toute demande Pi Roam.

## Droits

- `read` (recherche, opérations, statut) : `{ people: editor, agents: participant }` depuis la 0.4.1 (version 5 du kind). L’agent d’une session tient Participant de sa seule session pour un objet qui vit au-dessus d’elle ; une personne a besoin d’Editor sur l’objet ou à l’endroit où il vit.
- `review` (journal) : Editor, personnes seulement.
- `setup` (tester et enregistrer les identifiants) : Admin, et le serveur exige en plus le propriétaire.

## Gestion

`search` : recherche courte du catalogue (dix produits publiés visibles). `manage` : identifiant `catalog` et `request`, un objet JSON sérialisé qui est une requête REST telle quelle :

```json
{"method":"GET","path":"wc/v3/products/101548","query":{"context":"edit","_fields":"id,name,meta_data"}}
```
```json
{"method":"POST","path":"wc/v3/products","body":{"name":"Café","type":"variable","meta_data":[{"key":"_yoast_wpseo_title","value":"…"}]}}
```
```json
{"method":"POST","path":"wp/v2/media","file":"C:/chemin/image.webp","body":{"title":"…","alt_text":"…","post":42}}
```

- `method` : `GET` (défaut), `OPTIONS` (schéma d’une route), `POST`, `PUT`, `PATCH`, `DELETE`.
- `path` : route relative à `https://www.cafes-querry.com/wp-json/` (`wc/v3/products/42`, `wc/v3/orders/41850/notes`, `wp/v2/pages/42`, `wp/v2/media`, `cq-toolkit/v1/products/42/text-generation`, `wc/v3/reports/sales`…). Sans query ni remontée.
- `query` : paramètres d’URL (`context=edit`, `_fields`, `per_page`, `page`, `search`, `status`, `after`, `before`, `include`, `meta_data[0][key]`…). Une valeur tableau répète le paramètre.
- `body` : corps JSON complet, tous les champs de l’API (`meta_data`, `brands`, `dimensions`, `tax_class`, `attributes`, `default_attributes`, `line_items`, `fee_lines`…). Requête et corps jusqu’à 1 Mo.
- `file` : chemin local d’un fichier pour un téléversement multipart (`POST`, `wp/v2/media`…) ; `body` fournit alors les champs du formulaire (`title`, `alt_text`, `post`…).
- La réponse est le corps JSON renvoyé par WordPress/WooCommerce, tel quel (plafonné à 400 000 caractères : utiliser `_fields`, `per_page` et `page`). Une erreur HTTP remonte son statut et le code et le message WordPress/WooCommerce.
- Lectures, créations et modifications unitaires sont immédiates. Seuls `DELETE`, `POST …/batch` et `POST wc/v3/orders/{id}/refunds` demandent la confirmation d’une personne : le worker intercepte l’appel `manage` (hook `beforeTool`) et lève une demande Pi Roam `mourey.woocommerce.approval` (type `request`, `notice: false`) : sa carte s’affiche sous l’appel dans la conversation et sa ligne dans l’Inbox des personnes de la session (Participant ou plus). L’appel reste en attente (`sleep`) aussi longtemps que la demande est ouverte, y compris après un redémarrage ; la personne confirme (`{ allow: true }`, « Confirmer sur la boutique ») ou refuse, et le règlement réveille l’appel : confirmé, l’opération s’exécute ; refusé, expiré ou fermé, l’appel est bloqué avec la raison. Les agents ne peuvent pas répondre.

Journal des 200 derniers événements de `manage`, avec identifiant de personne ou de session, sans corps des requêtes, conservé sur l’objet (valeur `ledger` version 2 : la file d’attente de la version 1 est retirée à la migration).

Tests hors ligne : Node 26, `npm test` après installation des dépendances de développement.
