# Stockage des projets

[Documentation](../README.md) · [Administration du serveur](./operations.md)

## Stocker les fichiers dans S3

Tout service compatible S3 convient, notamment AWS S3, Cloudflare R2, Backblaze B2, MinIO, Garage ou SeaweedFS. Définissez les paramètres suivants pour le service `server` dans le fichier `.env` situé à côté de `docker-compose.yml`.

```sh
STORAGE=s3
S3_BUCKET=coltex
S3_ACCESS_KEY_ID=…
S3_SECRET_ACCESS_KEY=…
S3_REGION=us-east-1          # R2: auto
S3_ENDPOINT=https://…        # leave unset for AWS
S3_PREFIX=                   # optional folder inside the bucket
S3_PATH_STYLE=               # defaults to true when S3_ENDPOINT is set
```

Le serveur vérifie le compartiment au démarrage et refuse de démarrer s’il ne peut pas y accéder. Le compartiment doit déjà exister.

Le compilateur n’a pas accès à Internet. Avant chaque compilation, le serveur copie donc les fichiers à jour du projet depuis le compartiment vers `DATA_DIR/projects`, en se limitant aux changements. En mode S3, ce répertoire sert de cache. L’historique et les résultats de compilation restent sur le disque local. Si l’inventaire du miroir est endommagé, le serveur déplace les anciens fichiers vers `DATA_DIR/projects/.invalid-<project>-*` avant de reconstruire le miroir depuis le compartiment. Consultez le journal du serveur pour connaître le chemin exact. Gardez ce répertoire privé et vérifiez le projet reconstruit avant de récupérer l’espace supplémentaire.

### Migrer une instance existante vers S3

1. Arrêtez le serveur avec `docker compose stop server`.
2. Ajoutez les paramètres S3 ci-dessus.
3. Copiez les projets avec `docker compose run --rm server node src/cli.ts copy-storage`. Les projets déjà présents dans le compartiment sont ignorés et les fichiers locaux sont conservés.
4. Démarrez le serveur avec `docker compose up -d server`.

## Enregistrements interrompus

Au démarrage, le serveur rejoue les enregistrements en attente depuis `DATA_DIR/pending-saves`. Si le document a déjà été supprimé, le serveur conserve l’enregistrement dans un sous-répertoire `orphan-*` et consigne son emplacement dans le journal. Ces enregistrements peuvent contenir du texte source privé. Vérifiez la suppression et votre sauvegarde avant d’effacer toute copie conservée. Un enregistrement qui renvoie à un autre projet interrompt la récupération pour permettre une investigation.

<!-- source-sha256: b78b689cef0f5bdba66aba08d596e3cb444b23b5006d69eb7a8955cd0342cb46 -->
