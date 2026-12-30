# WooCommerce

Connecteur pour www.cafes-querry.com, API REST wc/v3 existante. Aucune extension WordPress. Désactivé par défaut à la première installation.

## Mise en service

1. `pi-roam plugin update git:github.com/MurphySunset/pi-roam-plugins@main` puis, si nécessaire, `pi-roam plugin on mourey.woocommerce`.
2. Créer un objet WooCommerce dans un espace réservé à l’équipe. Vérifier les droits hérités : **dès la 0.2, Editor sur cet objet permet la gestion**, sous réserve des capacités de la clé. Dans Partager, donner également Editor sur l’objet aux agents des sessions concernées : depuis un espace parent, leur rôle hérité est normalement plafonné à Participant. Ne pas partager les sessions avec des tiers.
3. Dans la vue WooCommerce → Compte WordPress, le propriétaire saisit l’identifiant du compte dédié et son mot de passe d’application (24 caractères, espaces acceptés), jamais le mot de passe de connexion. « Tester et enregistrer dans le coffre » contrôle WordPress users/me, puis la lecture des produits et commandes WooCommerce avant remplacement. Aucune écriture de test. Une paire REST WooCommerce reste utilisable sous « Autre méthode : clés API WooCommerce ». Une seule authentification active par objet. Ne pas transmettre de clé dans une conversation. Le coffre pi.secrets garde les valeurs et l’objet garde le jeton opaque. Révoquer les anciens accès dans le profil WordPress ou chez WooCommerce, y compris après suppression de l’objet. Un shell sous le compte du serveur ou un autre plugin serveur n’est pas isolé du coffre : réserver la machine à des personnes de confiance.
4. Demander à l’agent de lister les produits, puis les commandes. Pour vérifier l’écriture, utiliser un produit de test en brouillon. Une clé en lecture seule n’est pas promue lors de la mise à jour.

## Vue

La vue WooCommerce (rows natifs de la page : `RowHeading`, `RowList`, `InputRow`, `ActionRow`, `TextRow`, `RowNote`, `ErrorLine`) montre la connexion, le compte WordPress (propriétaire) et le journal des 200 dernières opérations, replié. Les demandes de confirmation n’y figurent plus : elles vivent dans la conversation et dans l’Inbox, comme toute demande Pi Roam.

## Gestion

`search` : recherche courte du catalogue. `manage` : identifiant `catalog` et `request` (objet JSON sérialisé). Lectures, créations et modifications unitaires immédiates, y compris changement de statut, notes publiques et promotions. Des e-mails et des mouvements de stock peuvent en résulter. Les résultats peuvent rester dans les conversations.

- `list` (20 par page selon le contrôleur, filtres selon ressource), `get` par `id`, `create` avec `data`, `update` avec `id` et `data`. Produits (brouillon par défaut), variations (`parent` produit), catégories, commandes, clients, coupons. Images par ID de média existant, pas de téléversement. Pas de modification de l’adresse de connexion ou du rôle d’un client.
- `notes` et `refunds` : lecture et ajout avec `parent` commande. Un remboursement exige `reason`, `amount` en texte décimal et `api_refund` explicite (true : passerelle, false : enregistrement manuel).
- `sales` et `top` : rapports `list` avec `date_min` et `date_max` au format AAAA-MM-JJ.
- `delete` par ID (hors clients, notes et remboursements ; catégories définitivement, autres via corbeille si disponible). `batch` : 1 à 20 modifications avec ID dans `data`, produits, variations, commandes ou coupons. Non atomique.

### Confirmation des opérations sensibles

Seuls `delete`, `batch` et la création de remboursements demandent une confirmation. Le worker du plugin intercepte l’appel `manage` (hook `beforeTool`) et lève une demande Pi Roam `mourey.woocommerce.approval` (type `request`, `notice: false`) : sa carte s’affiche sous l’appel dans la conversation et sa ligne dans l’Inbox des personnes de la session (Participant ou plus). L’appel reste en attente (`sleep`) aussi longtemps que la demande est ouverte, y compris après un redémarrage ; la personne confirme (`{ allow: true }`, « Confirmer sur la boutique ») ou refuse, et le règlement réveille l’appel : confirmé, l’opération s’exécute ; refusé, expiré ou fermé, l’appel est bloqué avec la raison. Les agents ne peuvent pas répondre. Le formulaire de la demande réutilise le résumé, les avertissements (suppression irréversible, lot non atomique, remboursement passerelle ou manuel, e-mails et stock) et la requête JSON ; la vue dépliée de l’Inbox montre la requête complète. En cas de délai dépassé ou de doute, vérifier la boutique avant toute nouvelle tentative.

Journal des 200 derniers événements de `manage`, avec identifiant de personne ou de session, sans corps des requêtes, conservé sur l’objet (valeur `ledger` version 2 : la file d’attente de la version 1 est retirée à la migration).

Exemples de `request` avant sérialisation :

```json
{"resource":"orders","action":"list","status":"processing"}
```
```json
{"resource":"products","action":"create","data":{"name":"Exemple","regular_price":"12.50","status":"draft"}}
```

Tests hors ligne : Node 26, `npm test` après installation des dépendances de développement.
