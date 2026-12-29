## [0.1.1]

### Fixed

- Limite la suppression automatique aux sessions. Vérifie que la marque est toujours dans sa session d’origine et que son échéance est toujours passée avant de la supprimer.
- Une erreur sur une session ne bloque pas la suppression des autres. Une session archivée est réexaminée après restauration.
- L’outil Annuler refuse les identifiants qui ne désignent pas une marque temporaire.

## [0.1.0]

### Added

- La marque `mourey.temp-sessions.mark` : une chose qui vit dans la place qu'elle marque, avec son `expiresAt`, son `markedAt` et ses `hours` (12 h par défaut, 1 h à 30 jours), sa tick « Gérer » (`extend`) et sa vue (« Session temporaire », avec Prolonger).
- Le balayage du serveur : une passe toutes les minutes (et une au démarrage, pour ce qui est expiré pendant que le Pi était éteint) supprime les places dont la marque est échue, transcript compris, par le Move de leur parent.
- Les outils des agents : `mourey__temp_sessions__mark__make`, `…__extend` et `…__cancel`.
- La marque recommandée en premier dans le « Créer ici » d'une session (`Recommended`, `place: SessionWorkspace`).
- Les textes français et anglais du plugin.