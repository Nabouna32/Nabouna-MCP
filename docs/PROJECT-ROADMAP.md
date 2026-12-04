# Feuille de route — Nabouna-MCP

- **Version :** 2.0
- **Mis à jour le :** 2026-12-04 09:20:00 (Europe/Paris)

## Objectif

Construire un MCP personnel central, indépendant des applications qu'il administre, capable de piloter Windows, plusieurs disques et projets, les outils de développement et les appareils connectés. L'agent connecté doit pouvoir découvrir les capacités, comprendre les outils et savoir les employer à partir de leurs descriptions et ressources MCP.

## Socle indépendant

- [x] Créer le dépôt public Nabouna32/Nabouna-MCP et protéger main.
- [x] Distribuer le dépôt sous licence MIT (choix confirmé par le propriétaire ; fichier LICENSE).
- [x] Extraire une copie indépendante du MCP 0.10.0.
- [x] Ajouter les espaces de travail persistants, chemins absolus, racine système, découverte des volumes fixes et protections des dossiers sensibles.
- [x] Ajouter le superviseur du tunnel, le redémarrage à la demande, le redémarrage automatique après panne et la surveillance du code statique.
- [x] Ajouter le statut du serveur, la notification MCP tools/list_changed, le wrapper de contrôle et la gestion de la tâche de démarrage Windows.
- [x] Ajouter la validation de syntaxe PowerShell à la CI Windows.
- [x] Ajouter les tests d'intégration du superviseur, de surveillance du code et de persistance des racines.
- [x] Valider Git, PowerShell, npm, Wrangler, Supabase et Playwright depuis un projet externe avec résolution des CLI locales.
- [ ] Valider le nouveau profil tunnel et le raccordement ChatGPT sans interrompre l'ancien serveur avant le basculement.
- [ ] Actualiser l'inventaire des outils dans la page ChatGPT et renommer l'application en Nabouna-MCP.
- [ ] Installer la tâche Windows de démarrage automatique après validation du raccordement.

## Agent et découverte des capacités

- [ ] Concevoir un catalogue de capacités MCP consultable progressivement par domaine, avec cas d'usage et workflows.
- [ ] Améliorer les descriptions des outils pour exposer prérequis, effets, permissions, risques et résultats.
- [ ] Ajouter des ressources et prompts MCP qui expliquent comment choisir et enchaîner les outils, sans charger tout le manuel dans chaque échange.
- [ ] Vérifier la découverte et l'usage des capacités avec plusieurs clients/agents MCP, pas seulement ChatGPT.
- [ ] Documenter les 85 outils existants dans un catalogue utilisateur complet, organisé par domaine.

## Accès multi-projets et Windows

- [x] Ajouter un workingDirectory absolu aux commandes Git, PowerShell, npm, Deno, Wrangler, Supabase et Playwright ; résoudre les CLI locales Wrangler, Supabase et Playwright.
- [ ] Ajouter la gestion explicite des permissions et des profils d'exécution élevés, sans contournement UAC.
- [ ] Ajouter les opérations Windows : logiciels, fonctionnalités, services, tâches planifiées, périphériques et diagnostics.
- [x] Ajouter le socle d’inventaire du registre Windows, le statut winget, la liste des paquets, la recherche et la consultation des métadonnées en lecture seule (PR #4).
- [x] Documenter les cinq outils logiciels existants, leurs paramètres, effets, limites et exemples (guide spécialisé).
- [ ] Ajouter l’installation, la mise à jour et la désinstallation avec identifiant exact, vérification des métadonnées et accord préalable pour tout téléchargement susceptible de dépasser 1 Go.
- [ ] Ajouter un registre de machines, utilisateurs et appareils connectés.

## Hôte Android permanent — étude

- [ ] Étudier l'hébergement d'un agent Nabouna léger sur Redmi Pad Pro via Termux, avec démarrage au boot et supervision.
- [ ] Définir les fonctions propres à Android (fichiers autorisés, shell Termux, état système, réseau, stockage) et celles qui restent sur Windows.
- [ ] Définir un transport privé authentifié entre la tablette, le PC Windows lorsqu'il est allumé et les agents distants.
- [ ] Évaluer la fiabilité H24 : restrictions HyperOS, économie d'énergie, veille, température, alimentation et santé de batterie.
- [ ] Vérifier si le serveur web de développement peut tourner sur la tablette ; conserver la CI et le déploiement de production sur les infrastructures prévues, sans transformer la tablette en hébergeur public par défaut.

## Reconstruction du poste

La reconstruction doit être pilotée par des manifestes versionnés : logiciels et versions, fonctionnalités Windows, outils de développement, projets, paramètres non sensibles, navigateurs, services et tâches planifiées.

Distinguer les éléments installables automatiquement, les validations UAC/redémarrages, les licences et activations, les pilotes dépendant du matériel, les données personnelles et les secrets en coffre séparé. Chaque restauration produit un rapport de conformité et ne prétend pas avoir restauré ce qui n'a pas été vérifié.

## Modules et appareils

- [ ] Ajouter les modules Kodi et PS4 après découverte de leurs interfaces et capacités réelles.
- [ ] Ajouter la supervision des services et des processus longue durée.
- [ ] Ajouter des sauvegardes et restaurations vérifiables des configurations non sensibles.

## Critères de sécurité et d'exploitation

- L'accès global utilise les permissions réelles du compte Windows ; il ne contourne ni UAC, ni ACL, ni authentification.
- Les outils fichiers acceptent des chemins absolus dans les racines autorisées et refusent les liens sortant de ces racines.
- Les profils de navigateur, secrets, clés privées et identifiants restent protégés et hors de Git.
- Les volumes amovibles et lecteurs réseau sont ajoutés explicitement.
- Les opérations destructrices visent une cible explicite et disposent d'une confirmation adaptée.
- Toute installation susceptible de télécharger plusieurs gigaoctets requiert l'accord préalable du propriétaire ; une taille inconnue ne doit jamais être considérée comme inférieure à 1 Go.
- Le tunnel ne bascule qu'après CI verte, démarrage du nouveau superviseur, découverte des outils et test de connexion effectifs.
- Chaque outil livré dispose d'une documentation en langage simple : objectif, paramètres, effets, permissions, exemples, erreurs et limites.
