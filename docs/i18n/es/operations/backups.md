# Copias de seguridad y restauración

[Documentación](../README.md) · [Administración del servidor](./operations.md)

## Copias de seguridad

En **Configuración → Almacenamiento y copias de seguridad**, los administradores pueden configurar una carpeta WebDAV en Nextcloud, ownCloud, un NAS (Synology, QNAP), Apache o nginx con WebDAV, o `rclone serve webdav`. Para Nextcloud, usa una URL del tipo `https://cloud.example.org/remote.php/dav/files/<user>/ColTex/` y una contraseña de aplicación. Con **Probar conexión** puedes comprobar si ColTex puede crear y eliminar un archivo en esa carpeta.

Cada copia de seguridad ocupa un solo archivo, `coltex-backup-<date>-<time>.zip` (hora UTC). Contiene el volcado de la base de datos y, para cada proyecto, los archivos, el historial y el repositorio del puente Git. Así, los clones existentes pueden seguir recibiendo cambios con pull tras la restauración. Haz la copia ahora o prográmala a una hora fija todos los días o todas las semanas. Tras una copia correcta, se eliminan de la carpeta las más antiguas que excedan el número que se debe conservar. Los demás archivos quedan intactos.

### Cifrado

Los archivos protegidos con contraseña usan AES-256 y terminan en `.zip.enc`. Guarda la contraseña por separado. Sin ella no podrás abrir el archivo.

| Secreto de la instancia | Qué conservar |
| --- | --- |
| Generado por ColTex, copia cifrada | El archivo incluye el secreto generado. Conserva el archivo y su contraseña. |
| Generado por ColTex, copia sin cifrar | El archivo omite el secreto. Si necesitas conservarlo, guarda el archivo `DATA_DIR/.secret` original en un lugar seguro. |
| Proporcionado mediante `COLTEX_SECRET` | Ninguno de los dos tipos de archivo incluye este valor. Proporciona el secreto original tanto al proceso de restauración como al servidor en ejecución. El archivo de Compose predeterminado no lo transmite desde `.env`. |

Si el servidor restaurado tiene un secreto distinto, los usuarios deben volver a iniciar sesión y hay que reconectar los servicios de IA. Verifica la identidad de los usuarios bloqueados por la verificación en dos pasos y ejecuta `coltex reset-2fa <email>` para cada cuenta afectada. Esto elimina el autenticador anterior y los códigos de recuperación. Pide a los usuarios que vuelvan a configurar la verificación en dos pasos en **Configuración → Cuenta** y guarden los nuevos códigos de recuperación.

Puedes abrir una copia cifrada con las siguientes herramientas estándar.

```sh
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -in coltex-backup-….zip.enc -out backup.zip
```

### Espacio temporal

Reserva espacio local para el volcado de la base de datos, una instantánea de los archivos de los proyectos (incluidas las fuentes de S3), el historial de Git, los paquetes de Git y el archivo de copia de seguridad. Git puede compartir objetos inmutables en el mismo sistema de archivos. Los guardados pueden quedar en espera mientras el servidor toma la instantánea. El empaquetado de Git, la compresión ZIP, el cifrado y la subida se realizan después de liberar los bloqueos de escritura.

### Restauración

Restaura en una instalación nueva con una base de datos y un directorio de datos vacíos. El servidor puede haberse iniciado una vez siempre que nadie se haya registrado. Usa también un destino vacío para el almacenamiento de objetos. Reserva espacio para la copia descifrada del archivo cifrado, los archivos extraídos, el historial y la base de datos de PostgreSQL. Tras el descifrado, la CLI comprueba el sistema de archivos de datos teniendo en cuenta el volcado SQL, las entradas descomprimidas, los paquetes de Git y el espacio asignado a los archivos. La estimación para PostgreSQL es orientativa. Comprueba por separado el espacio en su volumen para tablas, índices y WAL. Las descargas de proyectos también usan una instantánea temporal privada hasta que se cierra el flujo.

Si la restauración se detiene tras empezar a modificar el destino, el marcador `.restore-in-progress` bloquea el inicio y las actualizaciones. Conserva la copia de seguridad y el destino de la restauración fallida para examinarlos. Vuelve a intentarlo con una base de datos, un directorio de datos y un destino de almacenamiento nuevos. Eliminar el marcador a mano puede exponer datos incompletos.

1. Instala ColTex en el equipo nuevo (la misma versión u otra más reciente) con la configuración de almacenamiento que quieras usar allí. No crees ninguna cuenta.
2. Detén el servidor con `docker compose stop server`.
3. Coloca el archivo de copia de seguridad en `./data/`.
4. Para un archivo cifrado, lee la contraseña en Bash sin mostrarla ni registrarla en el historial de comandos. El subshell descarta la variable al salir.

   ```bash
   (
     read -r -s -p 'Backup password: ' COLTEX_BACKUP_PASSWORD || exit 1
     printf '\n'
     export COLTEX_BACKUP_PASSWORD
     docker compose run --rm -e COLTEX_BACKUP_PASSWORD server \
       node src/cli.ts restore /data/coltex-backup-….zip.enc
   )
   ```

   Para un archivo sin cifrar, omite `-e COLTEX_BACKUP_PASSWORD` y usa el nombre del archivo `.zip`. La CLI restaura la base de datos, los archivos de los proyectos, el historial y el secreto de la instancia si está incluido. Se niega a sobrescribir datos de proyectos existentes.
5. Antes de iniciar el servidor, comprueba el secreto según la tabla anterior. Inícialo con `docker compose up -d server`. Una versión de ColTex más reciente aplica sus migraciones al arrancar. Ejecuta `coltex check`, verifica el inicio de sesión y el acceso a los proyectos restaurados y haz una compilación de prueba.

<!-- source-sha256: f1dd22b7ae90356b6663346636fea5fc1d080f4c96fdd1815ae1a545c43eaa6f -->
