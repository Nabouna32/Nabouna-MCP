# AGENTS.md — Règles communes Nabouna-MCP

- **Version :** 1.5
- **Mis à jour le :** 2026-12-04 10:05:40 (Europe/Paris)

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

- Les tests locaux sont encouragés pour obtenir un retour rapide : `npm run test:mcp` et `npm run test:supervisor`.
- GitHub Actions est la validation officielle avant fusion : runner Windows propre, installation reproductible, audit des dépendances, navigateurs Playwright, vérification de syntaxe et tests d'intégration MCP/superviseur.
- Un succès local ne remplace jamais le résultat CI du SHA exact.
- En cas d'échec, lire le job et les logs, corriger la cause et conserver les tests pertinents. Ne pas affaiblir une suite pour obtenir artificiellement un résultat vert.

## 5. Sécurité et portée réelle

- Nabouna-MCP n'est pas une sandbox. PowerShell et les modules dynamiques s'exécutent avec les permissions du compte Windows qui lance le serveur.
- Les outils fichiers acceptent des chemins absolus dans les racines persistantes ; les chemins relatifs partent du dépôt par défaut. Les racines absentes restent enregistrées et signalées comme indisponibles ; elles ne bloquent pas le démarrage. Les racines ne contournent ni ACL, ni UAC, ni permissions Windows.
- Ne jamais commiter de jeton, mot de passe, clé privée, fichier `.env`, configuration locale ou donnée personnelle inutile. Les fichiers sensibles courants sont ignorés par `.gitignore`.
- Protéger les répertoires d'identifiants, profils de navigateur, clés privées et fichiers d'authentification connus. Les commandes PowerShell ne sont pas confinées par les protections des outils fichiers.
- Ne jamais prétendre contourner UAC, les ACL Windows, les licences ou une authentification.
- Les opérations destructrices doivent viser une cible explicite. Protéger les données sans ajouter de plafonds arbitraires aux commandes ou à leurs sorties.
- Toute installation susceptible de télécharger plusieurs gigaoctets nécessite l'accord préalable du propriétaire.

## 6. Supervision

- `npm start` démarre le superviseur Windows et le profil tunnel `nabouna-mcp`.
- Le superviseur redémarre le tunnel après panne ou demande explicite et surveille les fichiers statiques du cœur MCP.
- `npm run mcp` lance uniquement le serveur en mode développement, sans superviseur ; `server_restart` doit alors refuser la demande.
- La tâche Windows de démarrage à l'ouverture de session n'est installée qu'après validation du nouveau raccordement ChatGPT.
- Les profils de tunnel et identifiants restent dans `%APPDATA%`, hors du dépôt.

## 7. Documentation obligatoire des outils

La documentation est une partie du produit, pas une tâche facultative. **Aucun nouvel outil MCP ni changement significatif de comportement ne doit être livré sans documentation compréhensible par une personne qui ne connaît pas le code.**

Pour chaque outil, documenter au minimum :
- son nom exact et son objectif en langage courant ;
- quand l'utiliser et un exemple de demande ;
- chaque paramètre, son caractère obligatoire ou facultatif et sa valeur par défaut ;
- les données consultées ou modifiées et les effets concrets sur Windows ;
- les permissions, prérequis, demandes UAC, licences, redémarrages ou confirmations éventuels ;
- les résultats attendus, erreurs possibles et limites connues ;
- les risques et les opérations que l'outil ne réalise pas.

Les descriptions visibles par le client MCP doivent rester explicites et cohérentes avec le guide. Toute modification d'un outil doit mettre à jour le guide concerné, le README si nécessaire, les tests et la feuille de route dans la même PR. Ne pas dupliquer une information canonique : le README sert d'index, les guides spécialisés expliquent les fonctions en détail.

## 8. Feuille de route et documentation

- `README.md` est l'index d'installation, d'utilisation et de validation.
- `docs/PROJECT-ROADMAP.md` est la source canonique de l'état et des étapes du projet.
- Les guides spécialisés expliquent les fonctions et procédures en langage simple.
- Mettre à jour les documents canoniques concernés dans la même PR qu'un changement significatif.
- Les documents Markdown maintenus portent une version et une date/heure `AAAA-MM-JJ HH:mm:ss (Europe/Paris)`.
