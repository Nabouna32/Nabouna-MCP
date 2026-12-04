# Nabouna-MCP

Serveur MCP personnel exécuté sur Windows et accessible depuis ChatGPT via un tunnel local.

## État de migration

Ce dépôt indépendant reprend la base MCP 0.10.0 de Namesia. Le serveur historique reste actif dans `C:\dev\projects\Namesia` jusqu'à validation complète de la migration.

La première étape conserve les 70 outils existants. Les prochaines évolutions portent sur le périmètre multi-disques et multi-projets, la configuration reproductible du poste, puis les modules Windows, Kodi et PS4.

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

Le serveur utilise actuellement son dossier parent comme espace de travail principal. L'exécution PowerShell conserve les permissions du compte Windows et peut accéder aux autres emplacements de la machine. L'accès multi-racines des outils de fichiers et Git sera finalisé avant le basculement du tunnel.

## Sécurité

Le MCP n'est pas une sandbox. Ses commandes locales et ses modules disposent des permissions du compte Windows. Ne jamais commiter de secrets, jetons, clés privées, fichiers `.env` ou identifiants. Les secrets de restauration devront être conservés séparément dans un coffre sécurisé.
