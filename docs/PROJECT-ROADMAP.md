# Feuille de route — Nabouna-MCP

- **Version :** 2.3
- **Mis à jour le :** 2026-12-04 10:13:18 (Europe/Paris)

## Objectif

Construire un ensemble de MCP personnels, simples à utiliser, capables d'agir sur les machines et environnements réellement disponibles. Le propriétaire formule un besoin en langage courant ; l'agent identifie le projet, la machine et les capacités utiles, exécute les opérations autorisées, suit leur progression et restitue les résultats vérifiables.

**Décision d'architecture : un MCP par machine ou environnement d'exécution réellement indépendant, pas un MCP par projet ni un MCP central obligatoire.**

- Windows : un MCP généraliste pour la machine, ses projets et ses outils locaux.
- Android : un MCP distinct, adapté aux capacités et permissions Android/Termux.
- Toute autre machine ou environnement indépendant : un MCP propre lorsque ses capacités, son cycle de vie ou ses permissions le justifient.
- Les projets (Namesia, Kodi, OpenRbis, etc.) sont des espaces de travail, profils et procédures du MCP de leur machine, pas des serveurs MCP séparés par défaut.
- GitHub, Supabase, Cloudflare et les autres services externes restent accessibles par leurs connecteurs ou API adaptés ; ils ne sont pas dupliqués dans chaque MCP.
- Un registre commun peut décrire les machines, leur disponibilité, leurs capacités et leurs permissions. Il sert à la découverte et à l'orientation ; il ne devient pas un proxy obligatoire de toutes les commandes et données.

Cette architecture est une cible de conception. Le routage réel entre plusieurs serveurs dépend des capacités du client MCP utilisé et doit être validé avant de promettre une sélection entièrement automatique.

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

## Simplicité d'utilisation et découverte des capacités

L'objectif n'est pas de demander au propriétaire de connaître les noms des outils ni de choisir parmi des centaines d'entrées. L'agent doit partir de l'intention et sélectionner les capacités pertinentes.

- [ ] Auditer les 86 outils actuels : doublons, granularité, responsabilités, paramètres, effets, permissions, erreurs et utilité réelle.
- [ ] Définir un catalogue de capacités organisé par machine, domaine, projet, cas d'usage et niveau de risque.
- [ ] Décrire chaque outil avec des indications claires : quand l'utiliser, prérequis, effets, permissions, risques et résultats.
- [ ] Concevoir des workflows réutilisables qui enchaînent les outils pour les demandes courantes, sans exposer leur complexité au propriétaire.
- [ ] Étudier une découverte progressive des capacités afin d'éviter de charger inutilement des centaines de définitions dans chaque échange.
- [ ] Vérifier séparément les possibilités réelles des clients visés : ChatGPT, Codex et clients MCP tiers. Ne pas confondre la découverte dynamique d'une liste d'outils avec une recherche à la demande qui ne charge que les outils utiles.
- [ ] Mesurer les coûts de contexte, la latence, la précision de sélection et les erreurs avec un catalogue représentatif de plusieurs centaines d'outils.
- [ ] Conserver des outils explicites et auditables pour les opérations sensibles ; ne pas remplacer aveuglément tout le catalogue par un outil générique opaque.
- [ ] Documenter les 86 outils existants dans un catalogue utilisateur complet, organisé par domaine.

## Exécution autonome et tâches longues

L'expérience centrale doit permettre à l'agent d'exécuter le travail et d'en récupérer lui-même les résultats, sans demander au propriétaire de copier des commandes ou de retransmettre les journaux.

- [x] Auditer les commandes PowerShell, processus et outils existants : exécution synchrone, durée, sortie, code de retour, arrêt et récupération des résultats.
- [x] Définir un cycle de vie cohérent des tâches longues : démarrer, recevoir un identifiant, consulter l'état, lire les journaux, attendre, annuler et récupérer les artefacts.
- [x] Préserver stdout, stderr, code de sortie, commande, répertoire de travail et horodatages ; les références d'artefacts restent à compléter.
- [x] Distinguer sans ambiguïté les états réussi, échoué, en cours, annulé et finalisation.
- [ ] Permettre à l'agent de diagnostiquer une erreur et de poursuivre les corrections autorisées sans intervention manuelle répétitive.
- [ ] Demander une intervention humaine uniquement lorsqu'elle est réellement nécessaire : UAC, authentification interactive, choix engageant, opération destructive ambiguë ou intervention physique.
- [ ] Ne jamais annoncer une réussite tant que le processus n'est pas terminé et son résultat vérifié.
- [ ] Transférer les journaux volumineux et artefacts par des références adaptées plutôt que de saturer le contexte de conversation.

Le MCP Windows n'est pas une sandbox : les commandes héritent des permissions du compte Windows et ne contournent ni UAC, ni ACL, ni authentification, ni licence.

Limite actuelle : les sessions de processus sont conservées en mémoire et ne sont pas restaurées après un redémarrage du serveur MCP. La persistance et la reprise de suivi après redémarrage restent à concevoir.

## MCP Windows — machine et projets

- [x] Ajouter un workingDirectory absolu aux commandes Git, PowerShell, npm, Deno, Wrangler, Supabase et Playwright ; résoudre les CLI locales Wrangler, Supabase et Playwright.
- [ ] Ajouter la gestion explicite des permissions et des profils d'exécution élevés, sans contournement UAC.
- [ ] Ajouter les opérations Windows : logiciels, fonctionnalités, services, tâches planifiées, périphériques et diagnostics.
- [x] Ajouter le socle d’inventaire du registre Windows, le statut winget, la liste des paquets, la recherche et la consultation des métadonnées en lecture seule (PR #4).
- [x] Documenter les cinq outils logiciels existants, leurs paramètres, effets, limites et exemples (guide spécialisé).
- [ ] Ajouter l’installation, la mise à jour et la désinstallation avec identifiant exact, vérification des métadonnées et accord préalable pour tout téléchargement susceptible de dépasser 1 Go.
- [ ] Ajouter un registre de machines, utilisateurs et appareils connectés, sans en faire un proxy obligatoire des opérations locales.

## MCP Android permanent — étude

- [ ] Étudier l'hébergement d'un MCP Android sur Redmi Pad Pro via Termux, avec démarrage au boot et supervision.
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
