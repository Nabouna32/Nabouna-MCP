# Feuille de route — Nabouna-MCP

- **Version :** 3.0
- **Mis à jour le :** 2026-12-04 14:29:38 (Europe/Paris)

## Objectif

Fournir un serveur MCP local unique, simple à utiliser depuis ChatGPT Web, qui permet à l'agent de travailler directement dans plusieurs projets et d'exécuter les outils disponibles sur la machine. L'agent découvre les capacités utiles à la demande, agit dans le workspace choisi et restitue des résultats vérifiables.

## Décision d'architecture

**Le MCP Namesia 0.14.0 devient la base de référence de Nabouna-MCP.** Le serveur historique spécifique à Namesia n'est plus une architecture à maintenir en parallèle. Le dépôt Nabouna-MCP porte le serveur générique et son évolution.

La reprise est volontairement fidèle à l'architecture livrée dans Namesia :

- 40 outils MCP stables dans `tools/list`.
- `tool_catalog` pour découvrir les modules, les opérations et les schémas.
- `tool_invoke` pour valider les arguments avec le schéma réel puis exécuter l'opération.
- Modules intégrés d'édition, navigateur et diagnostics.
- Modules personnalisés gérés par création, mise à jour, rechargement et suppression.
- Espaces de travail persistants et commandes relatives au workspace actif.

Les fonctions spécifiques ajoutées auparavant dans Nabouna-MCP ne constituent plus une seconde architecture. Les capacités natives utiles à l'usage général — notamment PowerShell, commandes, Git, processus et lancement du tunnel — sont conservées dans la mesure où elles existent dans le MCP Namesia. Les outils Windows spécialisés d'inventaire logiciel ne font pas partie du catalogue de référence.

GitHub, Supabase et Cloudflare restent accessibles par leurs connecteurs dédiés lorsque ceux-ci répondent mieux au besoin. Le MCP local ne duplique pas leurs interfaces sans nécessité démontrée.

## État de la reprise

- [x] Reprendre le serveur MCP Namesia 0.14.0 dans `scripts/nabouna-mcp.mjs`.
- [x] Reprendre les modules d'édition, navigateur, diagnostics et gestion dynamique.
- [x] Porter le registre de workspaces et le rendre propre à Nabouna-MCP.
- [x] Reprendre le test d'intégration MCP.
- [x] Reprendre le test d'inventaire statique et d'invocation dynamique.
- [x] Aligner les scripts npm et la CI sur ces tests.
- [x] Réécrire le README et la feuille de route autour de cette architecture.
- [x] Supprimer les modules et tests spécialisés Windows ainsi que l'ancien registre multi-racines devenus orphelins.
- [ ] Vérifier la CI Windows sur le SHA de la PR.
- [ ] Effectuer les validations réelles depuis le PC et le client ChatGPT Web avant tout basculement du tunnel.

## Architecture technique

### Serveur et catalogue

- `scripts/nabouna-mcp.mjs` porte le serveur MCP et les outils de base.
- `scripts/nabouna-mcp-tools/tool-manager.mjs` expose le catalogue et l'exécuteur, ainsi que la gestion des modules personnalisés.
- `scripts/nabouna-mcp-tools/file-editing.mjs` fournit l'édition avancée et les checkpoints.
- `scripts/nabouna-mcp-tools/browser.mjs` fournit les interactions Playwright et les diagnostics navigateur.
- `scripts/nabouna-mcp-tools/diagnostics.mjs` normalise les rapports de diagnostic.
- `scripts/nabouna-mcp-tools/workspaces.mjs` gère les projets enregistrés et le workspace actif.

Le catalogue statique reste volontairement compact. Les opérations avancées ne sont pas ajoutées une par une à `tools/list` ; elles sont découvertes avec `tool_catalog` puis appelées par `tool_invoke`. L'objectif est de conserver une découverte précise sans transmettre toutes les définitions de tous les modules à chaque conversation.

### Espaces de travail

Le registre est stocké hors du dépôt dans `%LOCALAPPDATA%\\Nabouna-MCP\\mcp-workspaces.json` sous Windows ou `~/.config/Nabouna-MCP/mcp-workspaces.json` sous Linux.

Les outils `workspace_list`, `workspace_add`, `workspace_select` et `workspace_remove` permettent de gérer les projets. L'ajout d'un workspace enregistre un chemin existant ; il ne copie, ne déplace ni ne supprime ses fichiers.

### Commandes et tâches longues

Le serveur conserve les commandes PowerShell et les outils de développement du MCP Namesia. Les processus persistants servent aux compilations et serveurs qui dépassent la durée d'un appel MCP. L'agent doit distinguer une tâche terminée, en cours, échouée ou arrêtée ; il ne doit jamais annoncer un succès sans résultat exploitable.

Les sessions de processus sont actuellement en mémoire : leur continuité après redémarrage du serveur n'est pas garantie. La persistance des tâches et de leurs journaux est un axe d'amélioration à évaluer.

## Tests

La CI Windows doit valider au minimum :

1. Connexion MCP stdio et inventaire stable de 40 outils.
2. Découverte des modules et récupération des schémas d'opérations.
3. Invocation d'opérations avancées et stabilité de `tools/list`.
4. Lecture, écriture, déplacement et suppression dans un workspace de test.
5. Gestion des modules personnalisés et rejet des arguments invalides.
6. Parcours navigateur Playwright, captures, téléchargements et diagnostics.
7. Exécution de commandes et suivi des processus.
8. Test du cycle de vie des processus courts et persistants.
9. Audit des dépendances et syntaxe JavaScript/PowerShell.

Commandes de validation :

```powershell
npm ci
npm run test:mcp
npm run test:inventory
npm run test:processes
npm audit --audit-level=high
```

Aucun résultat n'est considéré comme validé avant la conclusion GitHub Actions du SHA exact. Les essais sur le PC réel restent complémentaires : connexion effective du tunnel, découverte des outils dans ChatGPT Web, sélection de plusieurs projets, accès au navigateur installé et reprise après redémarrage.

## Améliorations après la reprise

Priorités techniques, sans modifier la base avant d'avoir une CI verte :

1. **Fiabilité des tâches longues :** rendre l'état et les journaux récupérables après une reconnexion, puis étudier la reprise après redémarrage.
2. **Qualité du catalogue :** descriptions orientées intention, schémas stricts, exemples et erreurs explicites pour chaque opération.
3. **Mesure de charge :** suivre le nombre d'outils statiques, le volume JSON, les tokens estimés, la latence de découverte et la précision d'invocation.
4. **Échelle :** éprouver le catalogue avec plusieurs centaines d'opérations simulées sans gonfler `tools/list`.
5. **Ergonomie :** réduire les choix techniques demandés au propriétaire ; l'agent identifie le workspace et les capacités nécessaires à partir du langage naturel.

## Limites et règles

- Le MCP n'est pas une sandbox : les commandes héritent des permissions du compte Windows.
- Il ne contourne pas UAC, ACL, authentification, licences ou contrôles de la plateforme.
- Les secrets ne doivent apparaître ni dans les réponses, ni dans les journaux, ni dans Git.
- Une opération destructive doit viser une cible explicite et son effet doit être rapporté.
- Le serveur local n'est disponible que lorsque la machine, la session et le processus MCP sont actifs.
- Le tunnel actuel ne doit pas être basculé avant validation CI, validation réelle du serveur et connexion confirmée depuis ChatGPT Web.
