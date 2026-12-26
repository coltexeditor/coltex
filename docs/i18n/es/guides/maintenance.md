# Instalación y mantenimiento

[Documentación](../README.md) · [Administración del servidor](../operations/operations.md) · [Build from source (EN)](../../../develop/building.md)

Para instalar ColTex basta con ejecutar el comando de [Inicio rápido del README](../../../../readmes/es.md#quick-start). Te pide que elijas un idioma y una edición de TeX Live, instala la última versión estable en `~/coltex` y muestra las direcciones que puedes abrir. Esta copia de trabajo puede incluir funciones posteriores a la [última versión publicada](https://github.com/coltexeditor/coltex/releases/latest). Esta guía explica las opciones del instalador y cómo administrar, actualizar y recuperar la instancia. La guía [Administración del servidor](../operations/operations.md) trata el almacenamiento, los límites del compilador, las copias de seguridad y la restauración.

## Opciones de instalación

Usa Linux o macOS con Docker, al menos dos núcleos de CPU y 4 GB de memoria. Las imágenes precompiladas admiten x86-64 y ARM64. En Linux, el instalador también puede instalar Docker. Te pedirá que elijas un idioma y una edición de TeX Live.

| Edición | Descarga | Tamaño total instalado | Espacio libre recomendado |
| --- | --- | --- | --- |
| Standard (predeterminada) | Unos 3 GB | Unos 12 GB | 20 GB |
| Full | Unos 8 GB | Unos 23 GB | 35 GB |

Ambas ediciones incluyen los mismos paquetes de TeX. Standard incluye las fuentes habituales. Full añade más grosores de Noto CJK, el código fuente de los paquetes y manuales que puede consultar el agente de IA. Puedes cambiar de edición más adelante con `coltex edition full` o `coltex edition standard`.

Añade las opciones después de `bash -s --`. Por ejemplo, para elegir la edición Standard y el inglés en un script, ejecuta el siguiente comando.

```sh
curl -fsSL https://coltexeditor.github.io/install.sh | bash -s -- --edition standard --lang en
```

| Opción | Función |
| --- | --- |
| `--edition standard` o `--edition full` | Seleccionar una edición de TeX Live |
| `--lang LANG` | Elegir el idioma de la instalación, la CLI y la configuración inicial. Los códigos admitidos son `en`, `zh-CN`, `zh-TW`, `ja`, `ko`, `es`, `fr`, `de`, `pt-BR`, `it`, `ru`, `tr`, `vi` y `id`. |
| `--dir PATH` | Elegir el directorio de instalación |
| `--port 3690` | Establecer el puerto del anfitrión |
| `--domain tex.example.org` | Activar HTTPS mediante Caddy. Apunta el DNS al servidor y abre los puertos 80 y 443. |
| `--tailscale` | Unirte a tu tailnet mediante el enlace de inicio de sesión o el código QR |
| `--cloudflare-token TOKEN` | Usar un túnel existente de Cloudflare. Para la configuración interactiva tras instalar, `coltex cloudflare token` te pide el token. |
| `--cloudflare-quick` | Crear una URL pública temporal para hacer pruebas |
| `--version TAG` | Fijar una etiqueta de versión o usar `main` para seguir la rama pública actual |
| `--images REGISTRY` | Elegir `ghcr`, `aliyun` o una réplica de ghcr.io. En una instalación nueva se suelen probar ambos registros. |
| `--build` | Construir las imágenes en local |
| `--no-start` | Preparar la copia de trabajo y la configuración sin descargar imágenes ni iniciar servicios |
| `--repo URL` | Usar otro repositorio, por ejemplo un fork |

## Comandos habituales

Durante la instalación se crea un enlace a `coltex` en `~/.local/bin` para que puedas ejecutar el comando desde cualquier directorio. El comando `coltex help` enumera todos los comandos en el idioma elegido con `--lang` durante la instalación.

| Comando | Acción |
| --- | --- |
| `coltex check` | Comprobar la configuración efectiva, la autenticación en la base de datos, Valkey, el servidor y el compilador sin cambiar ajustes ni iniciar los servicios |
| `coltex recover` | Reanudar la recuperación de una actualización interrumpida |
| `coltex repair --dry-run` | Ver las reparaciones previstas sin aplicarlas |
| `coltex status` | Mostrar los contenedores, la dirección de ColTex y si responde |
| `coltex version` | Mostrar la versión instalada (o la rama y el commit) |
| `coltex logs [service]` | Seguir el registro del servidor o el de `postgres`, `valkey` o `compiler` |
| `coltex stop` / `coltex start` | Detener la instancia / volver a iniciarla aplicando los cambios de `.env` |
| `coltex restart` | Reiniciar solo el contenedor del servidor sin aplicar los cambios de `.env` |
| `coltex set-port <PORT>` | Cambiar el puerto del anfitrión en `.env`, volver a crear el contenedor del servidor y mostrar la nueva dirección |
| `coltex edition [standard \| full]` | Consultar o cambiar la edición de TeX Live |
| `coltex help` | Mostrar todos los comandos |

## Actualizaciones

`coltex update` cambia a la última versión publicada, descarga solo las imágenes que han cambiado y conserva la configuración y los datos. `coltex update <VERSION>` selecciona una versión concreta y `coltex update main` sigue la rama de desarrollo.

Mantén la instancia en marcha durante la comprobación previa. Haz una [copia de seguridad verificada](../operations/backups.md) antes de actualizar. La nueva copia de trabajo comprueba la base de datos existente antes de sustituir los contenedores. Si la comprobación falla, corrige el ajuste indicado y repite el mismo comando de actualización. La copia de trabajo ya puede mostrar la nueva versión en ese momento. También puedes reintentar una descarga interrumpida.

La actualización termina cuando el servidor responde, puede consultar PostgreSQL y acceder a Valkey y detecta un proceso de trabajo en la cola de compilación. Si falla el inicio después de cambiar los contenedores, revisa `coltex logs [service]` y ejecuta `coltex check`. Si hay una migración pendiente, la CLI la ejecuta en una copia de la base de datos. Antes de decidir abrir el nuevo servicio, la recuperación intenta reanudar la instalación original. A partir de esa decisión, completa la actualización para preservar las nuevas escrituras. En caso de interrupción, conserva intactos la copia de trabajo, los datos y las imágenes y ejecuta `coltex recover`. Antes de actualizar a mano, consulta [Recuperación de actualizaciones e instalaciones manuales antiguas](../operations/operations.md#actualizar-una-instalación-existente).

## Acceso remoto

Estas funciones también están disponibles en **Configuración → Red** en ColTex.

| Comando | Acción |
| --- | --- |
| `coltex tailscale up` | Unirte a tu tailnet (muestra un enlace de inicio de sesión y un código QR) |
| `coltex tailscale status` / `down` / `off` | Mostrar su estado, salir de la tailnet o desactivar Tailscale |
| `coltex cloudflare quick` | Crear una dirección pública temporal en trycloudflare.com |
| `coltex cloudflare token [TOKEN]` | Usar un túnel de Cloudflare con tu propio dominio (solicita el token) |
| `coltex cloudflare status` / `off` | Mostrar o detener el túnel |

## Cuentas y recuperación

| Comando | Acción |
| --- | --- |
| `coltex reset-password <email>` | Establecer una contraseña nueva para una cuenta |
| `coltex reset-2fa <email>` | Desactivar la verificación en dos pasos de una cuenta |
| `coltex unlock <email \| address>` | Desbloquear una cuenta o dirección tras intentos fallidos de inicio de sesión |
| `coltex system-admin <email>` | Asignar a otra cuenta el rol de administrador del sistema |
| `coltex cli <command…>` | Ejecutar cualquier otro comando de la CLI del servidor, por ejemplo `coltex cli restore <file>` |

## Configuración, datos y restablecimiento

El archivo `~/coltex/.env` contiene la configuración (puerto, `COLTEX_URL`, `TRUST_PROXY`, límites del compilador y demás opciones descritas en [Administración del servidor](../operations/operations.md)). Los datos y los proyectos se guardan en `~/coltex/data`. Tras editar `.env`, ejecuta `coltex start` para volver a crear los contenedores con la nueva configuración. Ejecutar solo `coltex restart` no la aplica. Para el puerto, `coltex set-port <PORT>` lo hace por ti.

Antes de una operación destructiva, revisa tu [procedimiento de copia de seguridad y restauración](../operations/backups.md). El comando `coltex reset` borra los datos de la instancia (cuentas, proyectos y base de datos) y vuelve a la configuración inicial. El comando `coltex uninstall` elimina la instancia, sus datos, las imágenes y el directorio de instalación. Docker permanece instalado. El restablecimiento conserva `.env`. Ninguna operación elimina objetos externos de S3 ni copias de seguridad de WebDAV. Ambas te piden que escribas primero el nombre del comando.

## Solución de problemas

- Si falla la descarga del instalador, vuelve a ejecutar el comando de instalación. Si falla la descarga de la actualización o la comprobación previa antes de cambiar los contenedores, corrige el problema indicado y repite el mismo comando `coltex update`.
- Si el despliegue se interrumpió después de empezar los cambios, deja intacta la instalación original. Espera a que termine la recuperación en curso o ejecuta `coltex recover` y, a continuación, `coltex check`.
- Si falla el inicio, ejecuta `coltex check` y revisa las reparaciones previstas con `coltex repair --dry-run`. Si la comprobación confirma un error de AOF de Valkey, lee el [procedimiento de recuperación](../operations/operations.md#recuperar-valkey-tras-un-apagado-inesperado) antes de ejecutar `coltex repair valkey`.

Si falla la instalación, revisa `~/coltex/install.log` o el registro del directorio de instalación personalizado. Si tienes problemas para descargar las imágenes, prueba el otro registro con `--images ghcr` o `--images aliyun`. Consulta [Imágenes precompiladas](../../../develop/distribution.md#prebuilt-images) para obtener más información sobre las réplicas. Para una instancia en marcha, empieza con `coltex status` y `coltex logs [service]` y consulta [Administración del servidor](../operations/operations.md).

<!-- source-sha256: ff53098a44c504474953ad722b8553e404a0bc851591c615411f94b73e89f814 -->
