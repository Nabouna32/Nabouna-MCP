# Guide des commandes et processus locaux

- **Version :** 2.2
- **Mis à jour le :** 2026-12-05 09:33:39 (Europe/Paris)

Nabouna-MCP permet à l'agent de lancer des commandes, de suivre les tâches longues et de récupérer leurs résultats directement. Le propriétaire n'a pas à recopier les commandes ni les journaux lorsque le MCP peut les consulter.

## Avant de commencer

- Le MCP Windows doit être démarré et joignable.
- Les commandes utilisent les permissions du compte Windows qui exécute Nabouna-MCP.
- Le serveur n'est pas une sandbox : PowerShell et les programmes locaux peuvent accéder aux ressources autorisées à ce compte, au-delà des protections des outils fichiers.
- Les commandes ne contournent ni UAC, ni ACL, ni authentification, ni licences.
- Le répertoire de travail doit exister et être accessible au serveur.

## Choisir le bon mode d'exécution

### `run_powershell` — commande PowerShell directe

À utiliser pour une commande courte dont on veut immédiatement le résultat.

Entrées :
- `command` (obligatoire) : commande PowerShell 7 à exécuter.
- `workingDirectory` (facultatif, par défaut `.`) : dossier de travail.
- `timeoutMs` (facultatif) : délai maximal positif en millisecondes. Sans cette valeur, aucun délai maximal n'est appliqué.

L'appel MCP attend la fin de la commande et retourne stdout, stderr, le code de sortie et l'indication d'un dépassement de délai.

Exemple : « Vérifie la version de PowerShell et affiche le dossier courant. »

### `run_command` — programme local direct

À utiliser pour exécuter un programme avec ses arguments, sans shell intermédiaire.

Entrées :
- `executable` (obligatoire) : exécutable à lancer.
- `arguments` (facultatif, tableau vide par défaut) : arguments séparés.
- `workingDirectory` (facultatif, par défaut `.`) : dossier de travail.
- `environment` (facultatif) : variables à ajouter ou remplacer pour le processus.
- `timeoutMs` (facultatif) : délai maximal positif en millisecondes.

L'appel MCP attend la fin du programme et renvoie ses sorties et son code de sortie.

### `start_process` — démarrer une tâche longue

À utiliser pour une compilation, un serveur de développement, un watcher ou toute commande qui doit continuer après le retour de l'appel MCP.

Entrées :
- `executable` (obligatoire) : exécutable à lancer.
- `arguments` (facultatif, tableau vide par défaut) : arguments séparés.
- `workingDirectory` (facultatif, par défaut `.`) : dossier de travail.
- `environment` (facultatif) : variables à ajouter ou remplacer pour le processus.

Le résultat fournit un identifiant UUID, le PID lorsqu'il est disponible, le dossier de travail, l'état initial et les horodatages. Trois journaux temporaires sont créés : un journal combiné et deux journaux séparés stdout/stderr. Le processus continue après le retour de l'appel MCP tant que le serveur et le processus restent opérationnels.

Exemple : « Lance la compilation de Kodi dans son dossier et suis son avancement jusqu'au résultat final. »

### `list_processes` — voir les tâches suivies

Aucune entrée. Retourne les processus démarrés par cette instance de Nabouna-MCP avec leur identifiant, exécutable, arguments, dossier, PID, état, code de sortie, signal éventuel, erreur et horodatages.

États possibles :
- `starting` : lancement en cours ;
- `running` : processus actif ;
- `finalizing` : processus terminé, journaux en cours de finalisation ;
- `succeeded` : processus terminé avec le code 0 et sans erreur de journal ;
- `failed` : erreur de lancement, code non nul, signal inattendu ou erreur de journal ;
- `cancelled` : arrêt demandé et confirmé ;
- `interrupted` : le serveur a redémarré et a perdu le suivi direct du processus. Son état réel doit être vérifié séparément.

Le champ `running` vaut vrai uniquement pour les états `starting` et `running`.

### `read_process_output` — récupérer les journaux

Entrées :
- `id` (obligatoire) : identifiant retourné par `start_process`.
- `clear` (facultatif, `false` par défaut) : vide les trois journaux après leur lecture.

Le résultat contient :
- `output` : journal combiné stdout/stderr, dans l'ordre observé par le serveur ;
- `stdout` : sortie standard uniquement ;
- `stderr` : sortie d'erreur uniquement ;
- les informations de cycle de vie, dont l'état et le code de sortie.

Les flux séparés permettent de distinguer les messages normaux des erreurs. Le champ `output` conserve le journal combiné pour les usages qui en ont besoin. La lecture ne supprime pas les journaux ; `clear: true` les vide après lecture.

### `wait_process` — attendre la fin

Entrées :
- `id` (obligatoire) : identifiant du processus.
- `timeoutMs` (facultatif) : durée positive en millisecondes.

Sans `timeoutMs`, le serveur attend la fin du processus sans limite. Le client MCP peut toutefois imposer son propre délai d'appel ; dans un échange interactif, préférer des attentes avec délai puis lire les journaux entre les attentes.

Avec `timeoutMs`, l'outil attend au plus la durée demandée. Si elle expire, il retourne l'état courant avec `timedOut: true`. Le processus continue à tourner après ce retour : le dépassement du délai d'attente n'annule pas la tâche.

### `stop_process` — arrêter une tâche

Entrée :
- `id` (obligatoire) : identifiant du processus.

Sur Windows, l'outil demande l'arrêt de l'arbre de processus avec `taskkill.exe`. Il attend ensuite la fermeture du processus suivi et retourne son état final. Un arrêt demandé et confirmé apparaît comme `cancelled`. Si l'arrêt échoue alors que le processus tourne toujours, l'outil retourne une erreur au lieu de prétendre que la tâche est arrêtée.

### `forget_process` — supprimer une session terminée

Entrée :
- `id` (obligatoire) : identifiant du processus.

Supprime la session de la liste, son fichier de métadonnées persistant et ses trois journaux. Un processus actif ne peut pas être oublié ; il faut d'abord l'arrêter ou attendre sa fin. Une session `interrupted` peut être oubliée après vérification de la situation réelle du processus.

## Parcours conseillé pour une compilation

1. Identifier le projet et son dossier de travail.
2. Vérifier les prérequis avec une commande courte si nécessaire.
3. Démarrer la compilation avec `start_process`.
4. Lire périodiquement les sorties avec `read_process_output` et vérifier l'état avec `list_processes`.
5. Utiliser `wait_process` pour attendre la fin, éventuellement avec un délai d'attente explicite.
6. Si le processus doit être interrompu, utiliser `stop_process` et vérifier l'état final retourné.
7. Lire les journaux finaux, vérifier le code de sortie et inspecter les artefacts avant d'annoncer un succès.
8. Utiliser `forget_process` lorsque les résultats ne sont plus nécessaires.

L'agent doit récupérer lui-même les journaux et les artefacts lorsque les outils le permettent. Le propriétaire n'a pas à retransmettre les sorties.

## Persistance et limites après redémarrage

Les métadonnées des sessions et les trois journaux sont conservés hors du dépôt : `%LOCALAPPDATA%\Nabouna-MCP\processes` sous Windows, ou `$XDG_STATE_HOME/Nabouna-MCP/processes` (à défaut `~/.local/state/Nabouna-MCP/processes`) sous Linux. Les arguments de commande et les variables d'environnement ne sont pas enregistrés dans les métadonnées.

Après redémarrage, les sessions terminées conservent leur état et leurs journaux. Les sessions qui étaient `starting`, `running` ou `finalizing` deviennent `interrupted` : l'identifiant et les journaux sont restaurés, mais le MCP ne se rattache pas au processus Windows et ne peut pas confirmer s'il tourne encore, s'il s'est terminé ou s'il a été arrêté. Vérifier le PID et l'état réel du processus avant toute décision ou suppression.

Cette persistance restaure l'historique et les résultats, pas la supervision active ni la capacité à arrêter un processus après redémarrage. Le champ `output` reste un journal combiné ; pour distinguer précisément les flux, utiliser `stdout` et `stderr`. Les commandes longues lancées avec `run_powershell` ou `run_command` restent synchrones : utiliser `start_process` pour les tâches longues.

## Sécurité

Les outils héritent des permissions du compte Windows qui exécute le MCP. Une commande peut modifier des fichiers, installer des logiciels, arrêter des services ou agir sur d'autres ressources accessibles à ce compte. Vérifier la cible et les effets avant toute opération destructive. Les demandes UAC, authentifications, licences et autorisations Windows restent applicables. Le point d'entrée `scripts/run-nabouna-mcp.mjs` retire `CONTROL_PLANE_API_KEY` et `OPENAI_API_KEY` de l'environnement avant de charger les outils : la clé utilisée par le tunnel n'est pas transmise au serveur MCP ni à ses commandes.

## Repères

- [Guide principal et installation](../README.md)
- [Feuille de route](PROJECT-ROADMAP.md)
- [Règles de sécurité et de contribution](../AGENTS.md)
