# Feuille de route — Nabouna-MCP

- **Version :** 3.2
- **Mis à jour le :** 2026-12-05 09:33:39 (Europe/Paris)

## Objectif

Fournir un serveur MCP local unique, simple à utiliser depuis ChatGPT Web, qui permet à l'agent de travailler directement dans plusieurs projets et d'exécuter les outils disponibles sur la machine. L'agent découvre les capacités utiles à la demande, agit dans le workspace choisi et restitue des résultats vérifiables.

## Décision d'architecture

**Le MCP Namesia 0.14.0 devient la base de référence de Nabouna-MCP.** Le serveur historique spécifique à Namesia n'est plus une architecture à maintenir en parallèle. Le dépôt Nabouna-MCP porte le serveur générique et son évolution. La version actuelle du serveur est **0.16.0**.

La reprise est volontairement fidèle à l'architecture livrée dans Namesia :

- 41 outils MCP stables dans `tools/list`.
- `tool_catalog` pour découvrir les modules, les opérations et les schémas.
- `tool_invoke` pour valider les arguments avec le schéma réel puis exécuter l'opération.
- Modules intégrés d'édition, navigateur et diagnostics.
- Modules personnalisés gérés par création, mise à jour, rechargement et suppression.
- Espaces de travail persistants et commandes relatives au workspace actif.

Les fonctions spécifiques ajoutées auparavant dans Nabouna-MCP ne constituent plus une seconde architecture. Les capacités natives utiles à l'usage général — PowerShell, commandes, Git, processus et lancement du tunnel — sont conservées et réintégrées lorsqu'elles complètent le socle repris. Les outils Windows spécialisés d'inventaire logiciel ne font pas partie du catalogue de référence.

GitHub, Supabase et Cloudflare restent accessibles par leurs connecteurs dédiés lorsque ceux-ci répondent mieux au besoin. Le MCP local ne duplique pas leurs interfaces sans nécessité démontrée.

## État de la reprise

- [x] Reprendre le serveur MCP Namesia 0.14.0 dans `scripts/nabouna-mcp.mjs`.
- [x] Reprendre les modules d'édition, navigateur, diagnostics et gestion dynamique.
- [x] Porter le registre de workspaces et le rendre propre à Nabouna-MCP.
- [x] Reprendre le test d'intégration MCP.
- [x] Reprendre le test d'inventaire statique et d'invocation dynamique.
- [x] Aligner les scripts npm et la CI sur ces tests.
- [x] Réécrire le README et la feuille de route autour de cette architecture.
- [x] Restaurer `wait_process`, les états explicites et les journaux stdout/stderr séparés perdus lors de la reprise du serveur.
- [x] Restaurer le paramètre `workingDirectory` de `run_powershell` pour cibler directement un dossier du workspace.
- [x] Isoler les clés de contrôle du tunnel du processus MCP avec un point d'entrée qui les retire avant le chargement des outils.
- [x] Charger explicitement le profil tunnel depuis `%APPDATA%\tunnel-client`, transmettre son dossier à tunnel-client et demander la clé masquée lorsqu'elle n'est pas déjà présente.
- [x] Restaurer dans le lanceur Nabouna-MCP le terminal PowerShell lisible et coloré de l'ancien Namesia, avec horodatage local, niveaux, composants, outils MCP et contexte dispatcher.
- [x] Vérifier le profil local `nabouna-mcp` sans modifier l'ancien profil ; après bascule, le port santé 8081 répond `ready`.

- [x] Supprimer les modules et tests spécialisés Windows ainsi que l'ancien registre multi-racines devenus orphelins.
- [x] Vérifier la CI Windows sur le SHA exact de la PR et sur le commit fusionné dans `main`.
- [x] Basculer le profil tunnel local `nabouna-mcp` vers le dépôt indépendant et vérifier depuis ChatGPT Web : serveur 0.15.0, workspace `C:\dev\projects\Nabouna-MCP`, 41 capacités et `/readyz` à `ready`.
- [x] Vérifier que `CONTROL_PLANE_API_KEY` et `OPENAI_API_KEY` sont absentes de l'environnement du serveur MCP.
- [x] Réenregistrer les workspaces `namesia`, `orbis-dev-kit` et `system` (`C:\`) dans le registre du nouveau serveur, en conservant `nabouna-mcp` comme workspace actif.
- [x] Persister les métadonnées et journaux des sessions de processus, restaurer les tâches terminées et marquer `interrupted` celles dont le suivi actif a été perdu au redémarrage.
- [x] Rafraîchir la connexion ChatGPT `Namesia_Local` : `wait_process` est maintenant exposé dans la liste d'outils de cette session.

## Architecture technique

### Serveur et catalogue

- `scripts/run-nabouna-mcp.mjs` retire les clés d'authentification du tunnel avant de charger le serveur.
- `scripts/nabouna-mcp.mjs` porte le serveur MCP et les outils de base.
- `scripts/nabouna-mcp-tools/tool-manager.mjs` expose le catalogue et l'exécuteur, ainsi que la gestion des modules personnalisés.
- `scripts/nabouna-mcp-tools/file-editing.mjs` fournit l'édition avancée et les checkpoints.
- `scripts/nabouna-mcp-tools/browser.mjs` fournit les interactions Playwright et les diagnostics navigateur.
- `scripts/nabouna-mcp-tools/diagnostics.mjs` normalise les rapports de diagnostic.
- `scripts/nabouna-mcp-tools/workspaces.mjs` gère les projets enregistrés et le workspace actif.

Le catalogue statique reste volontairement compact. Les opérations avancées ne sont pas ajoutées une par une à `tools/list` ; elles sont découvertes avec `tool_catalog` puis appelées par `tool_invoke`. L'objectif est de conserver une découverte précise sans transmettre toutes les définitions de tous les modules à chaque conversation.

### Espaces de travail

Le registre est stocké hors du dépôt dans `%LOCALAPPDATA%\Nabouna-MCP\mcp-workspaces.json` sous Windows ou `~/.config/Nabouna-MCP/mcp-workspaces.json` sous Linux.

Les outils `workspace_list`, `workspace_add`, `workspace_select` et `workspace_remove` permettent de gérer les projets. L'ajout d'un workspace enregistre un chemin existant ; il ne copie, ne déplace ni ne supprime ses fichiers.

### Commandes et tâches longues

Le serveur conserve les commandes PowerShell et les outils de développement du MCP Namesia. `run_powershell` accepte un `workingDirectory` relatif au workspace actif, comme les autres commandes de développement. Les processus persistants servent aux compilations et serveurs qui dépassent la durée d'un appel MCP. Le cycle de vie expose les états `starting`, `running`, `finalizing`, `succeeded`, `failed`, `cancelled` et `interrupted`, avec `wait_process`, les journaux combinés et séparés stdout/stderr, ainsi qu'un arrêt qui attend la confirmation de fin. L'agent ne doit jamais annoncer un succès sans résultat exploitable.

Les métadonnées des sessions et leurs journaux sont persistés sous `%LOCALAPPDATA%\Nabouna-MCP\processes` sous Windows. Les sessions terminées sont restaurées avec leur état ; les sessions actives au moment du redémarrage deviennent `interrupted`. Le MCP ne se rattache pas aux processus Windows après redémarrage : l'état réel et la possibilité d'arrêt doivent être vérifiés séparément.

## Tests

Les validations attendues (CI Windows et intégration locale) sont :

1. Connexion MCP stdio et inventaire stable de 41 outils (CI).
2. Découverte des modules et récupération des schémas d'opérations (CI).
3. Invocation d'opérations avancées et stabilité de `tools/list` (CI).
4. Lecture, écriture, déplacement et suppression dans un workspace de test (intégration locale).
5. Gestion des modules personnalisés et rejet des arguments invalides (intégration locale).
6. Parcours navigateur Playwright, captures, téléchargements et diagnostics (intégration locale).
7. Exécution de commandes et suivi des processus (intégration locale).
8. Test du cycle de vie des processus, de la persistance des sessions et de la restauration après redémarrage (CI).
9. Isolation des clés de contrôle du tunnel avant l'exposition des outils (CI).
10. Audit des dépendances, syntaxe JavaScript/PowerShell et superviseur (CI).

Commandes de validation :

```powershell
npm ci
npm run test:mcp
npm run test:inventory
npm run test:processes
npm run test:security
npm audit --audit-level=high
```

Aucun résultat n'est considéré comme validé avant la conclusion GitHub Actions du SHA exact. Les essais sur le PC réel restent complémentaires : connexion effective du tunnel, découverte des outils dans ChatGPT Web, sélection de plusieurs projets, accès au navigateur installé et reprise après redémarrage.

## Améliorations après la reprise

Priorités techniques, sans modifier la base avant d'avoir une CI verte :

1. **Fiabilité des tâches longues :** démontrer sur le PC réel la persistance après redémarrage et définir une stratégie de vérification des processus encore actifs, sans prétendre se rattacher à leur flux.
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
