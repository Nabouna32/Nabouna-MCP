# Contrat autonome — Nabouna-MCP

- **Version :** 1.0
- **Mis à jour le :** 2026-12-04 04:38:33 (Europe/Paris)

## Périmètre autorisé

Dans le cadre d'un chantier explicitement engagé, l'agent peut inspecter le dépôt, concevoir, modifier le code et la documentation, lancer les tests locaux, créer des commits, pousser une branche, ouvrir une PR et suivre sa CI.

## Conditions de fusion

- Une seule PR de travail humaine ouverte à la fois.
- Diff relu et contrôles CI requis réussis sur le SHA exact.
- Pas de fusion si un risque de sécurité ou une régression non résolue subsiste.

## Limites

- Ne pas basculer le tunnel ni supprimer l'ancien serveur avant validation explicite de la migration.
- Ne pas contourner UAC, ACL, authentification ou licences.
- Ne pas exposer de secrets dans le dépôt, les logs ou les comptes rendus.
- Les modifications destructrices hors du dépôt doivent avoir une cible explicite et une autorisation adaptée.

## Compte rendu

Distinguer ce qui a été proposé, modifié localement, commité, poussé, validé par CI et fusionné. Fournir les SHA et liens vérifiés.