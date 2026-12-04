# Nabouna-MCP

- **Version :** 1.11
- **Mis à jour le :** 2026-12-04 10:10:46 (Europe/Paris)

Serveur MCP personnel pour Windows, les projets locaux et les outils de développement. Le serveur fonctionne localement et le tunnel expose son transport MCP à ChatGPT.

## Licence

Nabouna-MCP est distribué sous licence [MIT](LICENSE). Cette licence concerne le code de ce dépôt ; les dépendances conservent leurs propres licences.

## Architecture

Ce dépôt héberge le nœud MCP Windows. La décision d'architecture cible est un MCP par machine ou environnement d'exécution réellement indépendant : Windows dispose d'un MCP généraliste pour ses projets et outils locaux ; Android disposera d'un MCP distinct adapté à ses capacités. Les projets (Namesia, Kodi, OpenRbis, etc.) restent des espaces de travail et profils de ce nœud Windows, pas des MCP séparés par défaut. Les services externes conservent leurs connecteurs ou API adaptés.

Un registre commun de capacités pourra décrire les machines, leur disponibilité et leurs fonctions. Il servira à la découverte et à l'orientation, sans devenir un proxy obligatoire des opérations. Le routage automatique entre plusieurs serveurs dépend du client MCP et reste à valider.

Architecture technique actuelle du nœud Windows :

- `scripts/nabouna-mcp.mjs` : serveur MCP et outils natifs.
- `scripts/nabouna-mcp-tools/` : modules d'outils fichiers, navigateur, diagnostics et gestion dynamique.
- `scripts/workspace-registry.mjs` : espaces de travail persistants et résolution multi-racines.
- `scripts/supervisor.mjs` : superviseur du tunnel, redémarrage après panne ou demande, surveillance du code.
- `scripts/restart-control.mjs` : canal de contrôle et état du superviseur.
- `scripts/start-nabouna-tunnel.ps1` : lanceur Windows et superviseur.
- `scripts/run-nabouna-mcp.ps1` : démarre le processus MCP avec le contrôle de redémarrage activé.

## État actuel

Le dépôt indépendant reprend la base MCP 0.10.0 extraite de Namesia. Le serveur historique reste actif dans son dépôt d'origine jusqu'à validation complète de la migration et du raccordement ChatGPT.

Le serveur expose 86 outils intégrés, navigateur, diagnostic et inventaire Windows. Les opérations Windows utilisent les permissions réelles du compte qui lance le serveur. PowerShell et les commandes locales disposent des permissions du compte Windows qui lance le serveur ; le MCP n'est pas une sandbox.

Le PC doit être allumé, la session Windows ouverte et le serveur local démarré pour que les outils locaux fonctionnent. Le dépôt GitHub ne maintient pas le PC allumé et ne fournit pas un accès distant lorsque celui-ci est éteint.

## Espaces de travail et accès disque

Les chemins relatifs sont résolus depuis le dépôt Nabouna-MCP. Les outils fichiers acceptent aussi des chemins absolus situés dans un espace autorisé.

Au premier démarrage, deux racines sont créées : le dépôt Nabouna-MCP et le disque système Windows. `workspace_discover_drives` découvre et ajoute les autres volumes fixes. Les volumes amovibles et les lecteurs réseau doivent être ajoutés explicitement avec `workspace_add_root`. Un volume fixe momentanément absent reste enregistré et apparaît avec `available: false` ; il ne bloque pas le démarrage du serveur.

- `workspace_list_roots` affiche les racines autorisées.
- `workspace_add_root` ajoute un dossier ou volume absolu.
- `workspace_remove_root` retire une racine sans supprimer ses données.
- `workspace_discover_drives` découvre les volumes fixes présents.

Les liens symboliques qui sortent des racines sont refusés. Les dossiers d'identifiants, profils de navigateur, clés privées, fichiers `.env`, secrets Git et fichiers d'authentification connus sont protégés. Les commandes PowerShell restent libres et héritent des permissions du compte Windows : elles ne sont pas confinées aux racines des outils fichiers.

## Installation et démarrage

Prérequis : Windows 10/11, PowerShell 7, Node.js 26.x, Git, Deno 2.9.8 ou compatible et tunnel-client.

```powershell
npm ci
npx playwright install chromium webkit
npm start
```

`npm start` lance le superviseur et le profil tunnel `nabouna-mcp`. Le profil et ses identifiants sont conservés dans `%APPDATA%\tunnel-client`, jamais dans Git.

Pour lancer le serveur seul en mode développement, sans tunnel ni superviseur :

```powershell
npm run mcp
```

## Supervision et actualisation des outils

Le superviseur redémarre le tunnel après une sortie inattendue, avec temporisation progressive. Il surveille les fichiers du cœur et planifie un redémarrage après une modification. `server_restart` déclenche le même mécanisme à la demande.

- `server_status` expose l'état du processus et du superviseur.
- `server_refresh_tools` envoie la notification MCP standard `notifications/tools/list_changed`.
- Les modules dynamiques notifient déjà le client lorsqu'ils sont ajoutés, modifiés ou supprimés.

La page ChatGPT de l'application MCP propose aussi le bouton **Actualiser les outils**. Il recharge l'inventaire depuis le serveur ; il est possible de le déclencher avec l'automatisation Windows après reconnexion.

`server_install_autostart` installe une tâche Windows à l'ouverture de session ; `server_autostart_status` et `server_remove_autostart` permettent de la gérer. Cette tâche n'est installée qu'après validation du raccordement au nouveau profil.

## Processus et tâches longues

`run_powershell` et `run_command` exécutent une commande directement et attendent son résultat. Pour une compilation ou un serveur de développement, `start_process` démarre une tâche suivie par identifiant. `list_processes`, `read_process_output`, `wait_process`, `stop_process` et `forget_process` permettent de consulter son état, récupérer les journaux stdout/stderr, attendre sa fin, l'arrêter et nettoyer sa session.

**Guide détaillé :** [Comprendre les commandes et le suivi des processus](docs/PROCESS-MANAGEMENT.md).

Limite actuelle : les sessions sont conservées en mémoire et ne sont pas restaurées après un redémarrage du serveur MCP ; les journaux sont temporaires. Cette limite doit être prise en compte avant d'affirmer qu'une tâche reste suivie après un redémarrage.

## Tests et CI

```powershell
npm run test:mcp
npm run test:supervisor
npm run test:windows-software
npm audit --audit-level=high
```

GitHub Actions rejoue les contrôles sur un runner Windows propre : installation reproductible, audit des dépendances, navigateurs Playwright, syntaxe JavaScript et PowerShell, intégration MCP multi-projets, outils Windows et superviseur. Le résultat CI du SHA exact reste obligatoire avant fusion.

Les commandes Git, PowerShell, npm, Deno, Wrangler, Supabase et Playwright acceptent un `workingDirectory` absolu. Wrangler, Supabase et Playwright privilégient la version installée dans le projet ciblé ; la version embarquée par Nabouna-MCP est utilisée et signalée si le projet ne possède pas ce paquet.

## Inventaire des logiciels Windows

Les cinq outils logiciels actuellement livrés sont **en lecture seule** :

- `windows_list_installed_software` : inventorie les entrées de désinstallation du registre Windows.
- `windows_package_manager_status` : vérifie si winget est accessible.
- `windows_list_winget_packages` : liste les paquets reconnus par winget.
- `windows_search_software` : recherche un paquet dans une source winget.
- `windows_show_software` : consulte les métadonnées d'un identifiant exact.

Le registre ne détecte pas nécessairement les applications portables ou les logiciels sans entrée de désinstallation. La taille déclarée est indicative. Les résultats winget conservent leur sortie brute. Aucun outil ne permet encore d'installer, de mettre à jour ou de désinstaller un logiciel.

**Guide détaillé :** [Comprendre et utiliser les outils de logiciels Windows](docs/WINDOWS-SOFTWARE.md). Il décrit chaque outil, ses paramètres, les informations retournées, ses limites et des exemples de demandes.

## Catalogue complet des outils

Les 86 outils couvrent plusieurs domaines : fichiers et espaces de travail, commandes et processus, Git et GitHub, navigateurs, diagnostics, modules MCP dynamiques, supervision et gestion Windows. Le guide logiciel ci-dessus ne documente que les cinq outils logiciels actuellement disponibles. **Le catalogue utilisateur complet, avec une fiche simple pour chaque outil, reste à construire** ; il sera ajouté par domaine sans prétendre que les outils non documentés sont déjà expliqués.

## Reconstruction du poste

La reconstruction du poste est un objectif de conception : manifeste des logiciels et versions, fonctionnalités Windows, outils de développement, projets, paramètres non sensibles, navigateurs, services et tâches planifiées.

Les secrets et identifiants restent dans un coffre distinct. Les licences, activations, pilotes, données personnelles et éléments dépendant du matériel doivent être traités séparément. Chaque restauration doit produire un rapport de conformité et signaler les éléments qui nécessitent une intervention.

## Documentation

- [Règles du dépôt et obligation de documentation](AGENTS.md)
- [Contrat coopératif](docs/COOP-CONTRACT.md)
- [Contrat autonome](docs/AUTONOMOUS-CONTRACT.md)
- [Guide des commandes et du suivi des processus](docs/PROCESS-MANAGEMENT.md)
- [Feuille de route](docs/PROJECT-ROADMAP.md)
