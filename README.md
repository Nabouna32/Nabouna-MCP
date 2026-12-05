# Nabouna-MCP

- **Version :** 2.2
- **Mis à jour le :** 2026-12-05 09:33:39 (Europe/Paris)

Serveur MCP local généraliste, utilisable depuis ChatGPT Web pour agir sur les projets et l'environnement de développement de la machine hôte.

## Architecture de référence

Le serveur reprend la base **Nabouna-MCP 0.14.0**, portée depuis le MCP Namesia après les PR [#534](https://github.com/Nabouna32/Namesia/pull/534), [#536](https://github.com/Nabouna32/Namesia/pull/536), [#538](https://github.com/Nabouna32/Namesia/pull/538) et [#540](https://github.com/Nabouna32/Namesia/pull/540), puis l'enrichit en **version 0.16.0** dans le dépôt indépendant.

- `scripts/run-nabouna-mcp.mjs` : point d'entrée stdio qui retire les clés du tunnel de l'environnement avant de charger le serveur.
- `scripts/nabouna-mcp.mjs` : cœur MCP, fichiers, commandes, PowerShell, Git, processus et outils de développement.
- `scripts/nabouna-mcp-tools/` : modules intégrés d'édition, navigateur, diagnostics, espaces de travail et gestion dynamique.
- **41 outils MCP stables** exposés au client.
- `tool_catalog` découvre les modules, leurs opérations et leurs schémas.
- `tool_invoke` valide les arguments avec le schéma réel du module puis exécute l'opération.
- Les modules personnalisés peuvent être créés, mis à jour, rechargés et retirés sans modifier l'inventaire statique du serveur.

Cette architecture évite de transmettre des centaines de définitions d'outils à chaque connexion. Les descriptions détaillées et schémas ne sont récupérés que lorsque l'agent en a besoin.

## Espaces de travail

Le registre persistant est stocké hors du dépôt, dans `%LOCALAPPDATA%\Nabouna-MCP\mcp-workspaces.json` sous Windows ou `~/.config/Nabouna-MCP/mcp-workspaces.json` sous Linux.

- `workspace_list` : liste les projets enregistrés et le projet actif.
- `workspace_add` : ajoute un dossier existant comme projet.
- `workspace_select` : sélectionne le projet de travail.
- `workspace_remove` : retire une entrée sans supprimer ses fichiers.

Les chemins relatifs sont résolus depuis le workspace actif. Ajouter un projet ne copie, ne déplace et ne supprime aucun fichier.

## Capacités principales

- **Fichiers :** exploration, lecture, écriture, création, déplacement et suppression, avec lecture ciblée et checkpoints.
- **Commandes :** PowerShell avec dossier de travail sélectionnable, commandes système, Git, GitHub CLI, npm, Deno, Wrangler, Supabase et Playwright.
- **Processus :** démarrage et attente des tâches longues, états explicites, journaux stdout/stderr séparés, arrêt confirmé et récupération des résultats. Les métadonnées des sessions et leurs journaux sont conservés hors du dépôt dans `%LOCALAPPDATA%\Nabouna-MCP\processes` sous Windows. Après un redémarrage, les sessions précédemment actives sont restaurées avec l'état `interrupted` : leurs journaux restent consultables, mais le MCP ne se rattache pas au processus Windows et ne prétend pas connaître son état réel. Voir le [guide détaillé](docs/PROCESS-MANAGEMENT.md).
- **Navigateur :** Chromium et WebKit via Playwright, onglets, interactions, captures, console, réseau, téléchargements et audits d'accessibilité.
- **Diagnostics :** normalisation des rapports TypeScript, ESLint, SARIF, JUnit, Playwright et JSON.
- **Modules :** découverte et exécution à la demande, plus gestion des modules personnalisés.

Les commandes et processus s'exécutent avec les permissions réelles du compte Windows. Le MCP n'est pas une sandbox et ne contourne ni UAC, ni ACL, ni authentification, ni licences. Les secrets ne doivent jamais être exposés dans les sorties ou les commits.

## Installation et démarrage

Prérequis : Windows 10/11, PowerShell 7, Node.js 26.x, Git, tunnel-client et les navigateurs Playwright nécessaires.

```powershell
npm ci
npx playwright install chromium webkit
npm start
```

`npm start` utilise le lanceur local et le superviseur du tunnel. Le terminal présente les événements en temps réel avec heures locales, niveaux et composants colorés, nom de l'outil MCP et contexte utile ; les journaux techniques structurés restent conservés séparément. Le profil doit exister dans `%APPDATA%\tunnel-client\nabouna-mcp.yaml` et lancer `scripts/run-nabouna-mcp.ps1`, qui appelle le point d'entrée sécurisé `scripts/run-nabouna-mcp.mjs`. Le lanceur demande la clé du tunnel de manière masquée si `CONTROL_PLANE_API_KEY` n'est pas déjà définie dans la session ; il ne l'enregistre pas sur disque. Le profil YAML reste local et n'est pas commité ; la clé n'y est jamais stockée, seule la référence `env:CONTROL_PLANE_API_KEY` y figure pour l'authentification.

```powershell
npm run mcp
```

Cette commande démarre uniquement le serveur en transport stdio ; elle ne démarre pas le tunnel.

Le PC doit être allumé, la session Windows ouverte et le serveur local démarré pour que les outils locaux soient disponibles. Un dépôt GitHub ne maintient pas la machine allumée. Après une mise à jour qui modifie les outils statiques, rafraîchir la connexion MCP dans ChatGPT pour recharger la liste des outils ; le redémarrage du tunnel seul ne garantit pas la mise à jour du schéma côté client.

## Tests et validation

```powershell
npm run test:mcp
npm run test:inventory
npm run test:processes
npm run test:security
npm audit --audit-level=high
```

La CI GitHub Actions valide l'inventaire, le cycle de vie des processus, l'isolation des secrets, le superviseur, la syntaxe et l'audit npm sur un runner Windows propre : 41 outils statiques, découverte des modules, récupération des schémas, invocation à la demande, suivi des états, attente, journaux séparés, arrêt confirmé et retrait des clés de tunnel de l'environnement MCP. `npm run test:mcp` est la suite d'intégration complète à lancer sur le PC réel ; elle vérifie notamment les navigateurs installés, GitHub CLI authentifié, les outils de développement et les processus. Les parcours dépendant du PC réel restent à valider sur cette machine.

**Guide détaillé :** [Commandes et suivi des processus](docs/PROCESS-MANAGEMENT.md).

## Connecteurs externes

GitHub, Supabase et Cloudflare restent accessibles par leurs connecteurs dédiés lorsqu'ils sont disponibles. Le MCP local fournit les commandes et capacités de la machine ; il ne prétend pas remplacer automatiquement les connecteurs ni leurs permissions.

## Documentation

- [Règles du dépôt](AGENTS.md)
- [Contrat coopératif](docs/COOP-CONTRACT.md)
- [Contrat autonome](docs/AUTONOMOUS-CONTRACT.md)
- [Feuille de route](docs/PROJECT-ROADMAP.md)
