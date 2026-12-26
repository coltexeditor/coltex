# Sauvegarde et restauration

[Documentation](../README.md) · [Administration du serveur](./operations.md)

## Sauvegardes

Dans **Paramètres → Stockage et sauvegardes**, les administrateurs peuvent définir un dossier WebDAV sur Nextcloud, ownCloud, un NAS (Synology, QNAP), Apache ou nginx avec WebDAV, ou encore `rclone serve webdav`. Pour Nextcloud, utilisez une URL du type `https://cloud.example.org/remote.php/dav/files/<user>/ColTex/` et un mot de passe d’application. Le bouton **Tester la connexion** vérifie que ColTex peut y créer et supprimer un fichier.

Chaque sauvegarde tient dans un fichier `coltex-backup-<date>-<time>.zip` (heure UTC). Il contient un export de la base et, pour chaque projet, les fichiers, l’historique et le dépôt de la passerelle Git. Les clones existants peuvent ainsi toujours récupérer les modifications après restauration. Lancez la sauvegarde immédiatement ou programmez-la à heure fixe chaque jour ou chaque semaine. Après une sauvegarde réussie, les plus anciennes au-delà du nombre à conserver sont supprimées du dossier. Les autres fichiers restent intacts.

### Chiffrement

Les archives protégées par mot de passe utilisent AES-256 et portent l’extension `.zip.enc`. Conservez le mot de passe séparément. Sans lui, vous ne pourrez pas ouvrir l’archive.

| Secret de l’instance | Éléments à conserver |
| --- | --- |
| Généré par ColTex, sauvegarde chiffrée | L’archive contient le secret généré. Conservez l’archive et son mot de passe. |
| Généré par ColTex, sauvegarde non chiffrée | L’archive ne contient pas le secret. Si vous en avez besoin, gardez le fichier `DATA_DIR/.secret` d’origine en lieu sûr. |
| Fourni via `COLTEX_SECRET` | Aucun des deux types d’archives ne contient cette valeur. Fournissez le secret d’origine au processus de restauration et au serveur en fonctionnement. Le fichier Compose par défaut ne le transmet pas depuis `.env`. |

Si le secret du serveur restauré diffère, les utilisateurs doivent se reconnecter et il faut rétablir les connexions aux services d’IA. Vérifiez l’identité des utilisateurs bloqués par la vérification en deux étapes et exécutez `coltex reset-2fa <email>` pour chaque compte concerné. Cela supprime l’ancienne méthode d’authentification et les codes de récupération. Demandez aux utilisateurs de reconfigurer la vérification en deux étapes dans **Paramètres → Compte** et de conserver leurs nouveaux codes de récupération.

Vous pouvez ouvrir une sauvegarde chiffrée avec les outils courants suivants.

```sh
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -in coltex-backup-….zip.enc -out backup.zip
```

### Espace temporaire

Prévoyez de l’espace local pour l’export de la base, un instantané des fichiers des projets (sources S3 comprises), l’historique Git, les bundles et l’archive. Git peut partager les objets immuables sur un même système de fichiers. Les enregistrements peuvent devoir attendre pendant la création de l’instantané. Le regroupement des objets Git, la compression ZIP, le chiffrement et l’envoi s’effectuent après la libération des verrous d’écriture.

### Restauration

Restaurez dans une installation neuve avec une base et un répertoire de données vides. Le serveur peut avoir démarré une fois si personne ne s’est inscrit. Utilisez aussi une destination vide pour le stockage objet. Prévoyez de la place pour la copie déchiffrée d’une archive chiffrée, les fichiers extraits, l’historique et la base PostgreSQL. Après déchiffrement, la CLI vérifie le système de fichiers des données en tenant compte de l’export SQL, des entrées décompressées, des bundles Git et de l’espace alloué aux fichiers. L’estimation pour PostgreSQL est indicative. Vérifiez séparément l’espace disponible sur son volume pour les tables, les index et le WAL. Les téléchargements de projets utilisent aussi un instantané temporaire privé jusqu’à la fermeture du flux.

Si la restauration s’arrête après avoir commencé à modifier la destination, le marqueur `.restore-in-progress` bloque le démarrage et les mises à jour. Conservez la sauvegarde et la destination partiellement restaurée pour inspection. Réessayez avec une nouvelle base, un nouveau répertoire de données et une nouvelle destination de stockage. Supprimer le marqueur à la main risque d’exposer des données incomplètes.

1. Installez ColTex sur la nouvelle machine (même version ou version plus récente) avec les paramètres de stockage que vous comptez y utiliser. Ne créez pas de compte.
2. Arrêtez le serveur avec `docker compose stop server`.
3. Placez le fichier de sauvegarde dans `./data/`.
4. Pour une archive chiffrée, lisez le mot de passe dans Bash sans l’afficher ni l’inscrire dans l’historique du shell. Le sous-shell supprime la variable en se terminant.

   ```bash
   (
     read -r -s -p 'Backup password: ' COLTEX_BACKUP_PASSWORD || exit 1
     printf '\n'
     export COLTEX_BACKUP_PASSWORD
     docker compose run --rm -e COLTEX_BACKUP_PASSWORD server \
       node src/cli.ts restore /data/coltex-backup-….zip.enc
   )
   ```

   Pour une archive non chiffrée, omettez `-e COLTEX_BACKUP_PASSWORD` et utilisez le nom du fichier `.zip`. La CLI restaure la base, les fichiers des projets, l’historique et le secret de l’instance s’il est inclus. Elle refuse d’écraser des données de projet existantes.
5. Avant de démarrer le serveur, vérifiez le secret à l’aide du tableau ci-dessus. Lancez le serveur avec `docker compose up -d server`. Une version plus récente de ColTex applique ses migrations au démarrage. Exécutez `coltex check`, vérifiez la connexion et l’accès aux projets restaurés, puis faites une compilation d’essai.

<!-- source-sha256: f1dd22b7ae90356b6663346636fea5fc1d080f4c96fdd1815ae1a545c43eaa6f -->
