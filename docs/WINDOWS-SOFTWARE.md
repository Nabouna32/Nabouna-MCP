# Guide des outils de logiciels Windows

- **Version :** 1.0
- **Mis à jour le :** 2026-12-04 09:09:00 (Europe/Paris)

Ce guide explique les cinq outils logiciels actuellement intégrés à Nabouna-MCP. Ils servent à observer les logiciels présents sur Windows et à consulter le catalogue winget. **Ils ne modifient pas le PC.**

## Avant de commencer

- Le serveur Nabouna-MCP doit être démarré sur le PC Windows.
- Les commandes Windows sont exécutées avec les droits du compte qui lance le serveur.
- PowerShell 7 doit être disponible.
- Windows Package Manager (winget) est nécessaire pour les quatre outils qui interrogent son catalogue ou sa liste.
- L'inventaire du registre fonctionne indépendamment de winget.
- Le serveur n'est pas une sandbox : les commandes PowerShell générales ont les permissions réelles du compte Windows.

Si le PC est éteint, aucun de ces outils locaux ne peut fonctionner. Le dépôt GitHub contient le code, pas un accès distant permanent au PC.

## Les cinq outils

### 1. windows_list_installed_software

**À quoi sert-il ?** Dresser la liste des logiciels déclarés dans le registre de désinstallation Windows.

**Entrées :** aucune.

**Ce qu'il examine :**
- HKLM en vue 64 bits et 32 bits : logiciels déclarés pour la machine ;
- HKCU en vue 64 bits et 32 bits : logiciels déclarés pour l'utilisateur courant.

**Informations retournées :** nom, version, éditeur, date d'installation, taille déclarée lorsqu'elle existe, portée machine/utilisateur, vues du registre et identifiants de clés. Les entrées identiques provenant des deux vues sont regroupées ; deux clés d'installation différentes restent deux entrées, même si leur nom est identique.

**Limites :** les applications portables et les logiciels sans entrée de désinstallation peuvent manquer. La taille est déclarative et indicative, pas une mesure de l'espace réellement occupé. L'inventaire ne prouve pas qu'un logiciel fonctionne.

**Exemple de demande :** « Fais l'inventaire des logiciels installés sur mon PC. »

### 2. windows_package_manager_status

**À quoi sert-il ?** Vérifier si winget est accessible au compte Windows courant.

**Entrées :** aucune.

**Informations retournées :** disponibilité, chemin de l'exécutable et version lorsque le programme est présent.

**Limites :** un résultat indisponible ne déclenche pas l'installation de winget et ne bascule pas vers Chocolatey, Scoop ou un autre fournisseur. L'absence est signalée explicitement.

**Exemple de demande :** « Vérifie si winget est installé et accessible. »

### 3. windows_list_winget_packages

**À quoi sert-il ?** Demander à winget la liste des paquets qu'il reconnaît sur le PC.

**Entrées :**
- source (facultatif) : limite la liste à une source winget précise.

**Informations retournées :** version de winget, source demandée, code de sortie, sortie standard et erreurs de la commande. La sortie brute est conservée pour ne pas perdre des colonnes qui varient selon les versions de winget.

**Limites :** la liste de winget n'est pas nécessairement identique à l'inventaire du registre. Un paquet absent de cette liste n'est pas une preuve qu'aucun fichier correspondant n'existe sur le PC.

**Exemple de demande :** « Liste les logiciels détectés par winget. »

### 4. windows_search_software

**À quoi sert-il ?** Rechercher un logiciel dans une source winget, sans l'installer.

**Entrées :**
- query (obligatoire) : texte recherché ;
- source (facultatif, par défaut winget) : source interrogée ;
- exact (facultatif, par défaut false) : demande une correspondance exacte ;
- count (facultatif) : nombre maximal de résultats demandé à winget.

**Informations retournées :** requête, source, mode exact, version de winget, code de sortie et sortie brute.

**Conseil :** avant toute future opération d'installation, identifier le paquet par son identifiant exact et vérifier sa source et sa version. Un nom affiché seul n'est pas une identité suffisamment précise.

**Exemple de demande :** « Recherche Firefox dans la source winget et donne-moi les identifiants trouvés. »

### 5. windows_show_software

**À quoi sert-il ?** Consulter les métadonnées d'un paquet winget identifié précisément.

**Entrées :**
- id (obligatoire) : identifiant exact du paquet ;
- source (facultatif, par défaut winget) : source du paquet ;
- version (facultatif) : version à consulter.

**Informations retournées :** identifiant, source, version demandée, version de winget, code de sortie et sortie brute de winget.

**Limites :** cet outil consulte les métadonnées ; il ne télécharge et n'installe rien.

**Exemple de demande :** « Affiche les informations du paquet Mozilla.Firefox dans winget. »

## Comprendre les erreurs

- **winget indisponible :** le programme n'est pas accessible pour le compte Windows courant. Aucun autre gestionnaire n'est utilisé automatiquement.
- **Code de sortie non nul :** winget a signalé un échec. La sortie standard et les erreurs sont conservées pour aider au diagnostic.
- **Paquet introuvable :** vérifier l'identifiant exact et la source ; ne pas remplacer automatiquement par un paquet portant un nom ressemblant.
- **PC hors ligne ou éteint :** les outils locaux ne sont pas exécutables tant que le serveur Windows n'est pas démarré.

## Ce que ces outils ne font pas encore

Dans la version documentée ici, aucun outil ne permet d'installer, de mettre à jour ou de désinstaller un logiciel. Cette séparation est volontaire : l'observation et la modification du système sont deux niveaux de risque différents.

La prochaine étape doit ajouter ces opérations avec :
- une identité de paquet exacte (identifiant, source et version) ;
- une vérification préalable de la cible et de l'état installé ;
- une estimation fiable du téléchargement lorsque la source la fournit ;
- une demande d'accord explicite avant tout téléchargement susceptible de dépasser 1 Go ;
- un traitement visible des licences, demandes UAC, redémarrages et codes de sortie ;
- aucune tentative de contourner les permissions Windows.

Si la taille d'un téléchargement ne peut pas être vérifiée, elle doit être présentée comme inconnue : elle ne doit jamais être supposée inférieure à 1 Go.

## Repères

- [Guide principal et installation](../README.md)
- [Feuille de route](PROJECT-ROADMAP.md)
- [Règles de sécurité et de contribution](../AGENTS.md)
