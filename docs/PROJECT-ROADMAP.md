# Feuille de route — Nabouna-MCP

- **Version :** 1.2
- **Mis à jour le :** 2026-12-04 04:41:51 (Europe/Paris)

## Objectif

Construire un MCP personnel central, indépendant des applications qu'il administre, capable de piloter Windows, plusieurs disques et projets, les outils de développement et les appareils connectés.

## État de la migration

- [x] Créer le dépôt indépendant Nabouna32/Nabouna-MCP et le rendre public après audit.
- [x] Extraire une copie indépendante du MCP 0.10.0 et de ses 70 outils.
- [x] Créer un manifeste npm propre au MCP.
- [x] Auditer l'historique avec Gitleaks 8.30.1 : 8 commits analysés, aucune détection ; GitHub Secret Scanning : 0 alerte.
- [x] Activer Secret Scanning et Push Protection sur GitHub.
- [x] Protéger `main` : PR obligatoire, CI `Tests MCP sur Windows` requise, historique linéaire, pas de force push ni suppression.
- [x] Valider le socle par GitHub Actions sur le SHA `743c6a761513c2d4aa214c51b8e49102600752c6` (run `47260804468`).
- [ ] Reconfigurer le serveur pour un accès multi-disques et multi-projets avec des chemins explicites.
- [ ] Ajouter la configuration persistante des espaces de travail et des machines/appareils.
- [ ] Construire le manifeste de poste Windows et le processus de reconstruction après formatage.
- [ ] Migrer le tunnel vers Nabouna-MCP et vérifier la reconnexion ChatGPT.
- [ ] Retirer les fichiers MCP de Namesia après validation complète.

## Reconstruction du poste

La reconstruction doit être pilotée par des manifestes versionnés : logiciels et versions, fonctionnalités Windows, outils de développement, projets, paramètres non sensibles, navigateurs, services et tâches planifiées.

Le système doit distinguer :
- les éléments installables automatiquement ;
- les éléments qui nécessitent une validation UAC ou un redémarrage ;
- les licences et activations liées à un compte ;
- les pilotes et composants dépendant du matériel ;
- les données personnelles à sauvegarder séparément ;
- les secrets qui doivent rester dans un coffre sécurisé et ne jamais entrer dans Git.

Une reconstruction doit produire un rapport de conformité, signaler les éléments manquants et ne pas prétendre avoir restauré ce qui n'a pas été vérifié.

## Ordre de réalisation

1. Stabiliser le socle indépendant et sa CI.
2. Généraliser les chemins des outils fichiers, Git et navigateur sans confondre workspace par défaut et accès global.
3. Créer le manifeste de configuration Windows et les scripts idempotents d'installation/restauration.
4. Ajouter la supervision et la reprise du serveur/tunnel.
5. Ajouter les modules Kodi et PS4 après découverte de leurs interfaces et capacités réelles.

## Risques et critères

- L'accès global utilise les permissions réelles du compte Windows ; il ne contourne ni UAC, ni ACL, ni authentification.
- Les outils doivent afficher les cibles absolues et distinguer lecture, écriture et suppression.
- Les opérations destructrices doivent viser une cible explicite et exiger une confirmation adaptée.
- Aucun secret ne doit être exporté dans un manifeste ou un dépôt Git.
- Le tunnel ne bascule qu'après CI verte, démarrage du nouveau serveur, découverte des outils et test de connexion effectifs.