# Installation et maintenance

[Documentation](../README.md) · [Administration du serveur](../operations/operations.md) · [Build from source (EN)](../../../develop/building.md)

La commande de la section [Démarrage rapide du README](../../../../readmes/fr.md#quick-start) suffit pour installer ColTex. Elle vous demande de choisir une langue et une édition de TeX Live, installe la dernière version stable dans `~/coltex` et affiche les adresses à ouvrir. Cette copie de travail peut contenir des fonctionnalités plus récentes que la [dernière version publiée](https://github.com/coltexeditor/coltex/releases/latest). Ce guide explique les choix proposés par l’installeur, puis la gestion, la mise à jour et la récupération de l’instance. Le guide [Administration du serveur](../operations/operations.md) traite du stockage, des limites du compilateur, des sauvegardes et de la restauration.

## Options d’installation

Utilisez Linux ou macOS avec Docker, au moins deux cœurs de processeur et 4 Go de mémoire. Les images précompilées prennent en charge x86-64 et ARM64. Sous Linux, l’installeur peut aussi installer Docker. Il vous demande de choisir une langue et une édition de TeX Live.

| Édition | Téléchargement | Taille totale après installation | Espace libre recommandé |
| --- | --- | --- | --- |
| Standard (par défaut) | Environ 3 Go | Environ 12 Go | 20 Go |
| Full | Environ 8 Go | Environ 23 Go | 35 Go |

Les deux éditions contiennent les mêmes paquets TeX. L’édition Standard fournit les polices courantes. L’édition Full ajoute des graisses supplémentaires pour Noto CJK, les sources des paquets et des manuels que l’agent IA peut consulter. Pour changer d’édition ultérieurement, utilisez `coltex edition full` ou `coltex edition standard`.

Ajoutez les options après `bash -s --`. Par exemple, pour sélectionner l’édition Standard et l’anglais dans un script, exécutez la commande suivante.

```sh
curl -fsSL https://coltexeditor.github.io/install.sh | bash -s -- --edition standard --lang en
```

| Option | Fonction |
| --- | --- |
| `--edition standard` ou `--edition full` | Sélectionner une édition de TeX Live |
| `--lang LANG` | Choisir la langue de l’installation, de la CLI et de la configuration initiale. Les codes pris en charge sont `en`, `zh-CN`, `zh-TW`, `ja`, `ko`, `es`, `fr`, `de`, `pt-BR`, `it`, `ru`, `tr`, `vi` et `id`. |
| `--dir PATH` | Choisir le répertoire d’installation |
| `--port 3690` | Définir le port de l’hôte |
| `--domain tex.example.org` | Activer HTTPS via Caddy. Faites pointer le DNS vers le serveur et ouvrez les ports 80 et 443. |
| `--tailscale` | Rejoindre votre tailnet via le lien de connexion ou le code QR |
| `--cloudflare-token TOKEN` | Utiliser un tunnel Cloudflare existant. Pour une configuration interactive après installation, `coltex cloudflare token` vous demande le jeton. |
| `--cloudflare-quick` | Créer une URL publique temporaire pour les tests |
| `--version TAG` | Fixer une étiquette de version ou utiliser `main` pour suivre la branche publique actuelle |
| `--images REGISTRY` | Choisir `ghcr`, `aliyun` ou un miroir de ghcr.io. Une nouvelle installation teste normalement les deux registres. |
| `--build` | Construire les images en local |
| `--no-start` | Préparer la copie de travail et la configuration sans télécharger d’images ni démarrer de services |
| `--repo URL` | Utiliser un autre dépôt, par exemple un fork |

## Commandes courantes

L’installation crée un lien vers `coltex` dans `~/.local/bin` pour rendre la commande accessible depuis tout répertoire. La commande `coltex help` présente toutes les commandes dans la langue choisie avec `--lang` à l’installation.

| Commande | Action |
| --- | --- |
| `coltex check` | Vérifier la configuration effective, la connexion à la base, Valkey, le serveur et le compilateur sans modifier les paramètres ni démarrer les services |
| `coltex recover` | Reprendre la récupération après une mise à jour interrompue |
| `coltex repair --dry-run` | Examiner les réparations proposées sans les appliquer |
| `coltex status` | Afficher les conteneurs, l’adresse de ColTex et indiquer si le service répond |
| `coltex version` | Afficher la version installée (ou la branche et le commit) |
| `coltex logs [service]` | Suivre le journal du serveur ou celui de `postgres`, `valkey` ou `compiler` |
| `coltex stop` / `coltex start` | Arrêter l’instance / la redémarrer en appliquant les modifications de `.env` |
| `coltex restart` | Redémarrer uniquement le conteneur du serveur sans appliquer les modifications de `.env` |
| `coltex set-port <PORT>` | Changer le port de l’hôte dans `.env`, recréer le conteneur du serveur et afficher la nouvelle adresse |
| `coltex edition [standard \| full]` | Afficher ou changer l’édition de TeX Live |
| `coltex help` | Afficher toutes les commandes |

## Mises à jour

`coltex update` passe à la dernière version publiée, télécharge uniquement les images modifiées et conserve la configuration et les données. `coltex update <VERSION>` cible une version précise et `coltex update main` suit la branche de développement.

Laissez l’instance fonctionner pendant les vérifications préalables. Faites une [sauvegarde vérifiée](../operations/backups.md) avant la mise à jour. La nouvelle copie de travail vérifie la base existante avant de remplacer les conteneurs. Si la vérification échoue, corrigez le paramètre signalé et relancez la même commande de mise à jour. La copie de travail peut déjà afficher la nouvelle version à ce stade. Vous pouvez aussi réessayer après un téléchargement interrompu.

La mise à jour se termine quand le serveur répond, peut interroger PostgreSQL et joindre Valkey, et détecte un processus de travail sur la file de compilation. Si le démarrage échoue après modification des conteneurs, consultez `coltex logs [service]` et lancez `coltex check`. En cas de migration en attente, la CLI l’exécute sur une copie de la base. Avant la décision d’ouvrir le nouveau service, la récupération tente de relancer l’installation d’origine. Dès cette décision, elle termine la mise à jour pour préserver les nouvelles écritures. En cas d’interruption, gardez intacts la copie de travail, les données et les images, puis lancez `coltex recover`. Avant une mise à jour manuelle, consultez la rubrique [Récupération après une mise à jour et anciennes installations manuelles](../operations/operations.md#mettre-à-jour-une-installation-existante).

## Accès à distance

Ces fonctions sont aussi accessibles dans **Paramètres → Réseau** dans ColTex.

| Commande | Action |
| --- | --- |
| `coltex tailscale up` | Rejoindre votre tailnet (affiche un lien de connexion et un code QR) |
| `coltex tailscale status` / `down` / `off` | Afficher son état, quitter le tailnet ou désactiver Tailscale |
| `coltex cloudflare quick` | Créer une adresse publique temporaire sur trycloudflare.com |
| `coltex cloudflare token [TOKEN]` | Utiliser un tunnel Cloudflare avec votre propre domaine (demande le jeton) |
| `coltex cloudflare status` / `off` | Afficher ou arrêter le tunnel |

## Comptes et récupération

| Commande | Action |
| --- | --- |
| `coltex reset-password <email>` | Définir un nouveau mot de passe pour un compte |
| `coltex reset-2fa <email>` | Désactiver la vérification en deux étapes pour un compte |
| `coltex unlock <email \| address>` | Débloquer un compte ou une adresse après des échecs de connexion |
| `coltex system-admin <email>` | Attribuer le rôle d’administrateur système à un autre compte |
| `coltex cli <command…>` | Exécuter toute autre commande de la CLI du serveur, par exemple `coltex cli restore <file>` |

## Configuration, données et réinitialisation

Le fichier `~/coltex/.env` contient les paramètres (port, `COLTEX_URL`, `TRUST_PROXY`, limites du compilateur et autres options décrites dans [Administration du serveur](../operations/operations.md)). Les données et projets résident dans `~/coltex/data`. Après toute modification de `.env`, lancez `coltex start` pour recréer les conteneurs avec les nouveaux paramètres. La commande `coltex restart` seule ne les applique pas. Pour le port, `coltex set-port <PORT>` s’en charge.

Avant toute opération destructive, vérifiez votre [procédure de sauvegarde et de restauration](../operations/backups.md). La commande `coltex reset` supprime les données de l’instance (comptes, projets, base) et revient à la configuration initiale. La commande `coltex uninstall` supprime l’instance, ses données, ses images et son répertoire d’installation. Docker reste installé. La réinitialisation conserve `.env`. Aucune des deux opérations ne supprime les objets S3 externes ni les sauvegardes WebDAV. Toutes deux demandent de saisir d’abord le nom de la commande.

## Dépannage

- Si le téléchargement de l’installeur échoue, relancez la commande d’installation. Si le téléchargement de la mise à jour ou la vérification préalable échoue avant la modification des conteneurs, corrigez le problème signalé et relancez la même commande `coltex update`.
- Si le déploiement a été interrompu après le début des modifications, laissez l’installation d’origine intacte. Attendez la fin de la récupération en cours ou lancez `coltex recover`, puis exécutez `coltex check`.
- En cas d’échec au démarrage, lancez `coltex check` et examinez les réparations proposées avec `coltex repair --dry-run`. Si la vérification confirme une erreur AOF de Valkey, lisez la [procédure de récupération](../operations/operations.md#rétablir-valkey-après-un-arrêt-brutal) avant d’exécuter `coltex repair valkey`.

Si l’installation échoue, consultez `~/coltex/install.log` ou le journal de votre répertoire d’installation personnalisé. En cas de problème de téléchargement des images, essayez l’autre registre avec `--images ghcr` ou `--images aliyun`. La rubrique [Images précompilées](../../../develop/distribution.md#prebuilt-images) détaille les miroirs. Pour une instance active, commencez par `coltex status` et `coltex logs [service]`, puis consultez [Administration du serveur](../operations/operations.md).

<!-- source-sha256: ff53098a44c504474953ad722b8553e404a0bc851591c615411f94b73e89f814 -->
