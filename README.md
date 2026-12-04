# Nabouna-MCP

- **Version :** 1.1
- **Mis à jour le :** 2026-12-04 04:38:33 (Europe/Paris)

Serveur MCP personnel exécuté sur Windows et accessible depuis ChatGPT via un tunnel local.

## État de migration

Le dépôt indépendant reprend la base MCP 0.10.0 extraite de Namesia. Le serveur historique reste actif dans son dépôt d'origine jusqu'à validation complète de la migration.

Le serveur possède actuellement 70 outils couvrant les fichiers du workspace, les commandes Windows, Git, les processus, les diagnostics, Playwright et la gestion dynamique de modules. **PowerShell dispose des permissions du compte Windows et peut accéder aux ressources autorisées par ce compte.** Les outils spécialisés de fichiers, Git et navigateur restent pour l'instant liés au workspace courant ; l'extension multi-racines fait partie du chantier de migration avant basculement du tunnel.

## Prérequis

- Windows 10/11
- PowerShell 7
- Node.js 26.x
- Deno 2.9.8 ou version compatible
- Git
- GitHub CLI si les opérations GitHub locales sont utilisées

## Installation de développement

```powershell
npm ci
npx playwright install chromium webkit
```

## Tests et CI

Lancer `npm run test:mcp` sur le PC pendant le développement : la suite démarre le serveur MCP du dépôt et vérifie les outils, les commandes, les navigateurs et les interactions principales.

GitHub Actions rejoue ces contrôles sur un runner Windows propre. La CI installe les versions requises, exécute `npm audit`, installe Chromium et WebKit, vérifie la syntaxe JavaScript et lance les tests d'intégration. **Le résultat CI du SHA exact reste la référence avant fusion** : un succès local ne garantit pas que le dépôt fonctionne sur une machine vierge.

## Démarrage

```powershell
npm run mcp
```

Le script `scripts/start-nabouna-tunnel.ps1` démarre le tunnel et le serveur MCP associé.

## Reproductibilité du poste

La reconstruction du poste est un objectif de conception : manifeste de logiciels et versions, configuration Windows, espaces de travail, scripts d'installation et rapport de conformité. Les secrets et identifiants seront conservés dans un coffre distinct, jamais dans Git.

## Sécurité

Le MCP n'est pas une sandbox. Ses commandes locales et ses modules disposent des permissions du compte Windows. Ne jamais commiter de secrets, jetons, clés privées, fichiers `.env` ou identifiants. Les opérations destructrices doivent viser une cible explicite et être vérifiées.

## Documentation

- [Règles du dépôt](AGENTS.md)
- [Contrat coopératif](docs/COOP-CONTRACT.md)
- [Contrat autonome](docs/AUTONOMOUS-CONTRACT.md)
- [Feuille de route](docs/PROJECT-ROADMAP.md)