# Codex Images

Création et retouche de PNG via l’abonnement ChatGPT du fournisseur OpenAI Codex connecté dans Pi Roam. Pas de clé API ni de bascule payante. Les prompts et les références sont transmis à ChatGPT. Le quota images s’applique, même si une requête est interrompue : vérifier avant de relancer.

Décrire le format dans le prompt. Pour retoucher, choisir une seule source : jusqu’à cinq images de session, chemins locaux ou images récentes. Utiliser transparent_background pour demander un détourage. Les originaux restent dans la session ; export sur demande explicite avec image_ids et export_path. Ne jamais afficher le base64.

Adapté de @howaboua/pi-roam-codex-imagegen 0.1.0, Igor Warzocha (MIT, voir LICENSE). Autorisation par modèle et révision adaptée de mourey.codexrun. Interface privée de ChatGPT, susceptible de changer.
