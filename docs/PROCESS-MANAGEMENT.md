# Guide des commandes et processus locaux

- **Version :** 1.1
- **Mis à jour le :** 2026-12-04 10:14:42 (Europe/Paris)

Ce guide explique comment demander à Nabouna-MCP d'exécuter une commande, de suivre un processus long et de récupérer ses journaux sans que le propriétaire ait à ouvrir PowerShell ou à copier les sorties dans la conversation.

## Avant de commencer

- Le MCP Windows doit être démarré et joignable.
- Les commandes utilisent les permissions du compte Windows qui exécute Nabouna-MCP.
- Le serveur n'est pas une sandbox : une commande PowerShell peut accéder à toute ressource autorisée à ce compte, au-delà des racines des outils fichiers.
- Les commandes ne contournent ni UAC, ni ACL, ni authentification, ni licences.
- Le répertoire de travail doit exister et être accessible au serveur.

## Choisir le bon mode d'exécution

### run_powershell — commande PowerShell directe

À utiliser pour une commande courte dont on veut immédiatement le résultat.

Entrées :
- `command` (obligatoire) : commande PowerShell 7 à exécuter.
- `workingDirectory` (facultatif, par défaut `.`) : dossier de travail.
- `timeoutMs` (facultatif) : délai maximal positif en millisecondes. Sans cette valeur, aucun délai maximal n'est appliqué.

Le résultat contient notamment la sortie standard, la sortie d'erreur, le code de sortie et l'indication d'un dépassement de délai. L'appel MCP attend la fin de la commande.

Exemple de demande : « Vérifie la version de PowerShell et affiche le dossier courant. »

### run_command — programme local direct

À utiliser pour exécuter un programme avec ses arguments sans shell intermédiaire.

Entrées :
- `executable` (obligatoire) : exécutable à lancer.
- `arguments` (facultatif, par défaut tableau vide) : arguments séparés.
- `workingDirectory` (facultatif, par défaut `.`) : dossier de travail.
- `environment` (facultatif) : variables d'environnement à ajouter ou remplacer pour le processus.
- `timeoutMs` (facultatif) : délai maximal positif en millisecondes.

L'appel MCP attend la fin du programme et renvoie ses sorties et son code de sortie.

### start_process — démarrer une tâche longue

À utiliser pour une compilation, un serveur de développement, un watcher ou toute commande qui doit continuer après le retour de l'appel MCP.

Entrées :
- `executable` (obligatoire) : exécutable à lancer.
- `arguments` (facultatif, par défaut tableau vide) : arguments séparés.
- `workingDirectory` (facultatif, par défaut `.`) : dossier de travail.
- `environment` (facultatif) : variables d'environnement à ajouter ou remplacer.

L'outil renvoie un identifiant unique, le PID lorsqu'il est disponible, le dossier de travail, l'état initial et `logAvailable: true` lorsque les fichiers journaux sont créés. Le processus continue indépendamment de l'appel MCP initial tant que le serveur et le processus restent opérationnels.

Exemple de demande : « Lance la compilation de Kodi dans son dossier et suis son avancement. »

### list_processes — voir les tâches suivies

Aucune entrée. Retourne les processus démarrés par cette instance de Nabouna-MCP avec leur identifiant, exécutable, arguments, dossier, PID, état et horodatages.

États :
- `starting` : lancement en cours ;
- `running` : processus actif ;
- `finalizing` : processus terminé, journaux en cours de finalisation ;
- `succeeded` : processus terminé avec le code 0 ;
- `failed` : erreur de lancement, code non nul, signal inattendu ou erreur de journal ;
- `cancelled` : processus arrêté à la demande.

### read_process_output — récupérer les journaux

Entrées :
- `id` (obligatoire) : identifiant retourné par `start_process`.
- `clear` (facultatif, par défaut `false`) : vide les journaux après leur lecture.

Le résultat contient :
- `output` : journal combiné stdout/stderr, dans l'ordre observé par le serveur ;
- `stdout` : sortie standard uniquement ;
- `stderr` : sortie d'erreur uniquement ;
- l'état courant, le code de sortie, le signal et les horodatages disponibles.

Les flux séparés permettent de distinguer les messages normaux des erreurs. Le champ `output` conserve le journal combiné pour les usages existants.

### wait_process — attendre la fin

Entrées :
- `id` (obligatoire) : identifiant du processus.
- `timeoutMs` (facultatif) : durée positive en millisecondes.

Sans `timeoutMs`, le serveur attend la fin du processus sans limite. Le client MCP peut toutefois imposer son propre délai d'appel ; pour un agent interactif, préférer des attentes courtes répétées et lire les journaux entre les attentes. Avec `timeoutMs`, l'outil attend au plus la durée demandée ; si elle expire, il retourne l'état courant avec `timedOut: true`. Le processus continue à tourner après un retour dû au délai.

### stop_process — arrêter une tâche

Entrée :
- `id` (obligatoire) : identifiant du processus.

Sur Windows, l'outil demande l'arrêt de l'arbre de processus avec `taskkill`. Il attend ensuite la fermeture du processus suivi et retourne son état final. Un arrêt demandé apparaît comme `cancelled`.

### forget_process — supprimer une session terminée

Entrée :
- `id` (obligatoire) : identifiant du processus.

Supprime la session de la liste et ses trois journaux temporaires. Un processus actif ne peut pas être oublié ; il faut d'abord l'arrêter ou attendre sa fin.

## Parcours conseillé pour une compilation

1. Identifier le projet et son dossier de travail.
2. Vérifier les prérequis avec une commande courte si nécessaire.
3. Démarrer la compilation avec `start_process`.
4. Lire périodiquement les sorties avec `read_process_output` et vérifier l'état avec `list_processes`.
5. Utiliser `wait_process` pour attendre la fin, éventuellement avec un délai d'attente explicite.
6. Si le processus doit être interrompu, utiliser `stop_process` et vérifier l'état final retourné.
7. Lire les journaux finaux, vérifier le code de sortie et inspecter les artefacts avant d'annoncer un succès.
8. Utiliser `forget_process` lorsque les résultats ne sont plus nécessaires.

Le propriétaire ne doit pas retransmettre les journaux lorsque l'agent peut les lire directement avec ces outils.

## Limites actuelles à connaître

- Les sessions de processus sont conservées dans la mémoire de l'instance MCP. Si le serveur MCP redémarre, leur inventaire et leur identifiant de session ne sont pas restaurés.
- Les journaux sont écrits dans le répertoire temporaire du système. Ils ne constituent pas une archive durable et peuvent être supprimés par le système.
- Les processus suivis ne disposent pas encore d'une reprise de supervision après redémarrage du serveur MCP.
- Le champ `output` est un journal combiné ; pour distinguer précisément les flux, utiliser `stdout` et `stderr`.
- Les commandes longues lancées avec `run_powershell` ou `run_command` restent synchrones. Pour une tâche longue, utiliser `start_process`.

Ces limites sont explicites : Nabouna-MCP ne doit jamais prétendre qu'une tâche est suivie ou terminée si son état n'est plus vérifiable.

## Sécurité

Les outils héritent des permissions du compte Windows qui exécute le MCP. Une commande peut modifier des fichiers, installer des logiciels, arrêter des services ou agir sur d'autres ressources accessibles à ce compte. Vérifier la cible et les effets avant toute opération destructive. Les demandes UAC, authentifications, licences et autorisations Windows restent applicables.

## Repères

- [Guide principal et installation](../README.md)
- [Feuille de route](PROJECT-ROADMAP.md)
- [Règles de sécurité et de contribution](../AGENTS.md)
