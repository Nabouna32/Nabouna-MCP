# AGENTS.md — Règles communes Nabouna-MCP

- **Version :** 1.0
- **Mis à jour le :** 2026-12-04 04:38:33 (Europe/Paris)

Ce dépôt contient le serveur MCP personnel Nabouna-MCP et ses outils Windows. Il est indépendant du produit Namesia. Les règles propres au travail coopératif et autonome sont décrites dans les contrats ci-dessous.

## 1. Langue et traçabilité

- Toute communication durable dans le dépôt et sur GitHub est en français : documentation, issues, PR, commentaires et décisions.
- Les identifiants de code, fonctions, types et variables restent en anglais.
- Le dépôt Git est la source de vérité technique. Distinguer faits, hypothèses, propositions, décisions et actions effectuées.
- Ne jamais inventer un résultat de test, une validation CI, un SHA, une branche ou une action GitHub.

## 2. Contrats de travail

- [Contrat coopératif](docs/COOP-CONTRACT.md)
- [Contrat autonome](docs/AUTONOMOUS-CONTRACT.md)

Challenger les besoins et l'existant avec proportion : vérifier les hypothèses, exposer les risques et compromis, comparer les options et recommander clairement.

## 3. Changements et GitHub

- Toute évolution passe par une branche et une PR ; aucun push direct sur `main`.
- Garder une seule PR de travail humaine ouverte à la fois.
- Les PR, issues, commits et commentaires sont rédigés en français.
- Lire le diff complet avant de pousser. Ne pas écraser le travail concurrent ni réécrire l'historique partagé.
- Fusionner uniquement après les contrôles requis réussis sur le SHA exact de la PR.

## 4. Validation

- Les tests locaux sont encouragés pour obtenir un retour rapide : `npm run test:mcp`.
- GitHub Actions est la validation officielle avant fusion : runner Windows propre, installation reproductible, audit des dépendances, navigateurs Playwright, vérification de syntaxe et tests d'intégration MCP.
- Un succès local ne remplace jamais le résultat CI du SHA exact.
- En cas d'échec, lire le job et les logs, corriger la cause et conserver les tests pertinents. Ne pas affaiblir une suite pour obtenir artificiellement un résultat vert.

## 5. Sécurité et portée réelle

- Nabouna-MCP n'est pas une sandbox. PowerShell et les modules dynamiques s'exécutent avec les permissions du compte Windows qui lance le serveur.
- Ne jamais commiter de jeton, mot de passe, clé privée, fichier `.env`, configuration locale ou donnée personnelle inutile. Les fichiers sensibles courants sont ignorés par `.gitignore`.
- Ne jamais prétendre contourner UAC, les ACL Windows, les licences ou une authentification.
- À ce stade, PowerShell peut accéder aux ressources autorisées par le compte Windows ; les outils spécialisés de fichiers, Git et navigateur restent limités au workspace du dépôt. Ne pas annoncer un accès multi-racines avant son implémentation et ses tests.
- Les opérations destructrices doivent viser une cible explicite. Protéger les données sans ajouter de plafonds arbitraires aux commandes ou à leurs sorties.

## 6. Documentation

- `README.md` est l'index d'installation, d'utilisation et de validation.
- `docs/PROJECT-ROADMAP.md` est la source canonique de l'état et des étapes du projet.
- Mettre à jour les documents canoniques concernés dans la même PR qu'un changement significatif.
- Les documents Markdown maintenus portent une version et une date/heure `AAAA-MM-JJ HH:mm:ss (Europe/Paris)`.