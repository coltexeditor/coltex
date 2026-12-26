# Almacenamiento de proyectos

[Documentación](../README.md) · [Administración del servidor](./operations.md)

## Guardar archivos de proyectos en S3

Puedes usar cualquier servicio compatible con S3, como AWS S3, Cloudflare R2, Backblaze B2, MinIO, Garage o SeaweedFS. Define estos valores para el servicio `server` en el archivo `.env` situado junto a `docker-compose.yml`.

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

Al arrancar, el servidor comprueba el bucket y se niega a iniciar si no puede acceder a él. El bucket debe existir de antemano.

El compilador no tiene acceso a Internet. Antes de cada compilación, el servidor copia los archivos actuales del proyecto desde el bucket a `DATA_DIR/projects`, solo los que han cambiado. En modo S3, ese directorio sirve de caché. El historial y los resultados de compilación permanecen en el disco local. Si se daña el inventario de la réplica, el servidor mueve los archivos antiguos a `DATA_DIR/projects/.invalid-<project>-*` antes de reconstruirla desde el bucket. Consulta la ruta exacta en el registro del servidor. Mantén privado ese directorio y verifica el proyecto reconstruido antes de liberar el espacio adicional.

### Migrar una instancia a S3

1. Detén el servidor con `docker compose stop server`.
2. Añade la configuración de S3 indicada arriba.
3. Copia los proyectos con `docker compose run --rm server node src/cli.ts copy-storage`. Se omiten los proyectos que ya están en el bucket y se conservan los archivos locales.
4. Inicia el servidor con `docker compose up -d server`.

## Guardados interrumpidos

Al arrancar, el servidor vuelve a ejecutar los guardados pendientes de `DATA_DIR/pending-saves`. Si el documento ya se ha eliminado, conserva el registro en un subdirectorio `orphan-*` y anota su ubicación en el registro del servidor. Estos datos pueden contener texto fuente privado. Comprueba la eliminación y la copia de seguridad antes de borrar cualquier copia conservada. Un registro que apunte a otro proyecto detiene la recuperación para investigar el problema.

<!-- source-sha256: b78b689cef0f5bdba66aba08d596e3cb444b23b5006d69eb7a8955cd0342cb46 -->
