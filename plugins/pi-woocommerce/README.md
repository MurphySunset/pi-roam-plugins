# WooCommerce

Plugin Pi Roam facultatif, réservé à www.cafes-querry.com. Aucune extension WordPress. Après mise à jour du monorepo, activer `pi-roam plugin on mourey.woocommerce` et appliquer les changements.

Créer un objet WooCommerce dans un espace dédié, pas dans Global. Le propriétaire saisit dans sa vue une nouvelle paire WooCommerce REST en **lecture seule**, associée à un compte aux capacités minimales. Ne jamais coller les clés dans une conversation. Le coffre pi.secrets garde les valeurs, l’objet ne conserve que le jeton opaque. Remplacer via le formulaire et révoquer l’ancienne clé dans WooCommerce. Supprimer l’objet ne révoque pas la clé côté boutique.

Les titulaires du droit Lire (Editor et plus sur l’objet, y compris les agents autorisés) peuvent rechercher un produit par texte. Vérifier les droits hérités avant configuration. Les résultats peuvent rester dans les conversations. Aucun accès aux commandes, clients ou écritures. Pas de garantie d’isolation contre un shell sous le compte du serveur ou un autre plugin serveur : isoler ces accès avant de configurer une clé.

Test : `npm test` (Node 26). Vérification manuelle : rechercher un nom connu depuis une session autorisée, vérifier le refus depuis une session sans droit et le refus de configuration par un non-propriétaire.
