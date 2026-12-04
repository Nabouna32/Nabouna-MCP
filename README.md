# Nabouna-MCP

- **Version :** 2.0
- **Mis à jour le :** 2026-12-04 14:29:38 (Europe/Paris)

Serveur MCP local généraliste, utilisable depuis ChatGPT Web pour agir sur les projets et l'environnement de développement de la machine hôte.

## Architecture de référence

Le serveur reprend l'architecture **Nabouna-MCP 0.14.0**, portée depuis le MCP Namesia après les PR [#534](https://github.com/Nabouna32/Namesia/pull/534), [#536](https://github.com/Nabouna32/Namesia/pull/536), [#538](https://github.com/Nabouna32/Namesia/pull/538) et [#540](https://github.com/Nabouna32/Namesia/pull/540).

- `scripts/nabouna-mcp.mjs` : serveur MCP, fichiers, commandes, PowerShell, Git, processus et outils de développement.
- `scripts/nabouna-mcp-tools/` : modules intégrés d'édition, navigateur, diagnostics, espaces de travail et gestion dynamique.
- **40 outils MCP stables** exposés au client.
- `tool_catalog` découvre les modules, leurs opérations et leurs schémas.
- `tool_invoke` valide les arguments avec le schéma réel du module puis exécute l'opération.
- Les modules personnalisés peuvent être créés, mis à jour, rechargés et retirés sans modifier l'inventaire statique du serveur.

Cette architecture évite de transmettre des centaines de définitions d'outils à chaque connexion. Les descriptions détaillées et schémas ne sont récupérés que lorsque l'agent en a besoin.

## Espaces de travail

Le registre persistant est stocké hors du dépôt, dans `%LOCALAPPDATA%\\Nabouna-MCP\\mcp-workspaces.json` sous Windows ou `~/.config/Nabouna-MCP/mcp-workspaces.json` sous Linux.

- `workspace_list` : liste les projets enregistrés et le projet actif.
- `workspace_add` : ajoute un dossier existant comme projet.
- `workspace_select` : sélectionne le projet de travail.
- `workspace_remove` : retire une entrée sans supprimer ses fichiers.

Les chemins relatifs sont résolus depuis le workspace actif. Ajouter un projet ne copie, ne déplace et ne supprime aucun fichier.

## Capacités principales

- **Fichiers :** exploration, lecture, écriture, création, déplacement et suppression, avec lecture ciblée et checkpoints.
- **Commandes :** PowerShell, commandes système, Git, GitHub CLI, npm, Deno, Wrangler, Supabase et Playwright.
- **Processus :** démarrage de tâches longues, consultation des états et récupération des sorties.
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

`npm start` utilise le lanceur local et le superviseur du tunnel. Pour démarrer uniquement le serveur MCP en transport stdio :

```powershell
npm run mcp
```

Le PC doit être allumé, la session Windows ouverte et le serveur local démarré pour que les outils locaux soient disponibles. Un dépôt GitHub ne maintient pas la machine allumée.

## Tests et validation

```powershell
npm run test:mcp
npm run test:inventory
npm run test:processes
npm audit --audit-level=high
```

La CI GitHub Actions exécute les tests d'inventaire et de cycle de vie des processus sur un runner Windows propre : 40 outils statiques, découverte des modules, récupération des schémas, invocation à la demande, lancement, lecture et arrêt de processus. `npm run test:mcp` est la suite d'intégration complète à lancer sur le PC réel ; elle vérifie notamment les navigateurs installés, GitHub CLI authentifié, les outils de développement et les processus. Les parcours dépendant du PC réel restent à valider sur cette machine.

**Guide détaillé :** [Commandes et suivi des processus](docs/PROCESS-MANAGEMENT.md).

## Connecteurs externes

GitHub, Supabase et Cloudflare restent accessibles par leurs connecteurs dédiés lorsqu'ils sont disponibles. Le MCP local fournit les commandes et capacités de la machine ; il ne prétend pas remplacer automatiquement les connecteurs ni leurs permissions.

## Documentation

- [Règles du dépôt](AGENTS.md)
- [Contrat coopératif](docs/COOP-CONTRACT.md)
- [Contrat autonome](docs/AUTONOMOUS-CONTRACT.md)
- [Feuille de route](docs/PROJECT-ROADMAP.md)
