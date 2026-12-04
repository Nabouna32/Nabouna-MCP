# Guide des commandes et processus locaux

- **Version :** 2.0
- **Mis à jour le :** 2026-12-04 14:29:38 (Europe/Paris)

Nabouna-MCP permet à l'agent d'exécuter directement des commandes sur la machine et de suivre les processus qui doivent continuer après le retour de l'appel MCP.

## Commandes directes

### `run_powershell`

Exécute une commande PowerShell 7 sur la machine, depuis le workspace actif.

Paramètres :
- `command` : commande PowerShell à exécuter (obligatoire).
- `timeoutMs` : délai maximal positif en millisecondes (facultatif).

Aucun délai ni plafond de sortie n'est appliqué par défaut. L'outil attend la fin de la commande et retourne les sorties ainsi que le code de sortie.

### `run_command`

Exécute un programme local sans shell intermédiaire.

Paramètres :
- `executable` : chemin ou nom de l'exécutable (obligatoire).
- `arguments` : tableau d'arguments (facultatif, vide par défaut).
- `workingDirectory` : répertoire de travail existant (par défaut `.`).
- `environment` : variables à ajouter ou remplacer (facultatif).
- `timeoutMs` : délai maximal positif en millisecondes (facultatif).

L'outil attend la fin du programme et retourne les sorties et le code de sortie.

## Processus persistants

Pour une compilation, un serveur local ou un watcher, utiliser `start_process` plutôt qu'une commande synchrone.

### `start_process`

Paramètres :
- `executable` : exécutable à lancer (obligatoire).
- `arguments` : tableau d'arguments (facultatif, vide par défaut).
- `workingDirectory` : dossier de travail existant (par défaut `.`).
- `environment` : variables à ajouter ou remplacer (facultatif).

Le résultat fournit un identifiant, le PID disponible, l'exécutable, les arguments, le dossier de travail et l'indication de disponibilité du journal. Le processus continue après le retour de l'appel MCP.

### `list_processes`

Sans paramètre. Liste les processus lancés par l'instance actuelle, avec leur identifiant, leur commande, leur dossier, leur PID, leur état, leur code de sortie, leur signal éventuel et leur erreur éventuelle.

### `read_process_output`

Paramètres :
- `id` : identifiant retourné par `start_process` (obligatoire).
- `clear` : vide le journal après lecture (facultatif, `false` par défaut).

Les sorties standard et d'erreur sont réunies dans un journal unique. L'outil retourne ce journal dans `output`. Il ne fournit pas deux flux séparés.

### `stop_process`

Paramètre :
- `id` : identifiant du processus (obligatoire).

Sur Windows, l'outil demande l'arrêt de l'arbre de processus avec `taskkill.exe`. Il retourne le résultat de la demande d'arrêt ; l'agent doit ensuite consulter `list_processes` pour confirmer la fin effective.

### `forget_process`

Paramètre :
- `id` : identifiant du processus (obligatoire).

Supprime la session et son journal temporaire uniquement lorsque le processus est terminé ou qu'une erreur de lancement a été enregistrée. Un processus actif ne peut pas être oublié.

## Parcours conseillé

1. Vérifier le workspace actif et le dossier cible.
2. Démarrer la tâche avec `start_process`.
3. Conserver l'identifiant retourné.
4. Consulter périodiquement `read_process_output` et `list_processes`.
5. Si nécessaire, demander l'arrêt avec `stop_process`, puis vérifier l'état réel.
6. Ne déclarer le succès qu'après la fin du processus, le code de sortie et la vérification des artefacts.
7. Appeler `forget_process` lorsque le journal n'est plus utile.

Exemple de demande : « Lance la compilation de Kodi dans son dossier, suis les journaux et dis-moi si elle termine correctement. »

## Limites actuelles

- Les sessions sont conservées en mémoire et ne sont pas restaurées après un redémarrage du serveur MCP.
- Les journaux sont temporaires et combinent stdout et stderr.
- L'API ne propose pas encore d'outil d'attente dédié : l'agent interroge l'état et les journaux.
- `stop_process` confirme la demande d'arrêt, pas nécessairement la terminaison effective au même instant.
- Les commandes `run_powershell` et `run_command` sont synchrones ; utiliser `start_process` pour les tâches longues.

Ces limites doivent être prises en compte dans chaque compte rendu. L'agent ne doit jamais inventer un état de processus ou annoncer une tâche terminée sans preuve.

## Permissions

Les commandes héritent des permissions du compte Windows qui exécute le MCP. Le serveur n'est pas une sandbox et ne contourne ni UAC, ni ACL, ni authentification, ni licences. Vérifier la cible avant toute opération destructive.

## Repères

- [README](../README.md)
- [Feuille de route](PROJECT-ROADMAP.md)
- [Règles du dépôt](../AGENTS.md)
