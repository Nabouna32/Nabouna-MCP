# Nabouna-MCP

Serveur MCP personnel exécuté sur Windows et accessible depuis ChatGPT via un tunnel local.

## État de migration

Le dépôt indépendant reprend la base MCP 0.10.0 extraite de Namesia. Le serveur historique reste actif dans `C:\dev\projects\Namesia` jusqu'à validation complète de la migration.

Le serveur possède actuellement 70 outils couvrant les fichiers du workspace, les commandes Windows, Git, les processus, les diagnostics, Playwright et la gestion dynamique de modules. **PowerShell dispose déjà des permissions du compte Windows et peut accéder à l'ensemble des disques et dossiers.** Les outils de fichiers, Git et Playwright restent pour l'instant liés au workspace courant ; l'extension multi-racines fait partie du chantier de migration avant basculement du tunnel.

## Prérequis

- Windows 10/11
- PowerShell 7
- Node.js 26.x
- Git
- GitHub CLI authentifié si les opérations GitHub locales sont utilisées

## Installation de développement

```powershell
npm ci
npx playwright install chromium webkit
npm run test:mcp
```

## Démarrage

```powershell
npm run mcp
```

## Reproductibilité du poste

La reconstruction du poste est un objectif de conception : manifeste de logiciels et versions, configuration Windows, espaces de travail, scripts d'installation et rapport de conformité. Les secrets et identifiants seront conservés dans un coffre distinct, jamais dans Git.

## Sécurité

Le MCP n'est pas une sandbox. Ses commandes locales et ses modules disposent des permissions du compte Windows. Ne jamais commiter de secrets, jetons, clés privées, fichiers `.env` ou identifiants. Les opérations destructrices doivent viser une cible explicite et être vérifiées.
