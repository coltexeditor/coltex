# Gestionar el entorno de ejecución del agente de IA

El administrador del sistema de ColTex gestiona el motor de IA en **Servicios de IA → Motor de Pi**. La imagen del servidor solo incluye Pi 1.2.0, que funciona sin conexión y sin clave de verificación. Las demás versiones requieren una clave pública de confianza y un canal de distribución firmado. Las actualizaciones automáticas están desactivadas de forma predeterminada. La página web no permite cambiar la clave, el registro ni la URL del paquete.

## Cambiar de versión

Busca por número de versión. Pi 1.11.0 y 1.12.0 se pueden descargar bajo demanda una vez que figuran en el índice firmado. Al elegir una versión solo se carga su catálogo público de modelos. Revisa los cambios por proveedor antes de confirmar. La comparación excluye los puntos de conexión personalizados, no contacta con los proveedores ni verifica permisos de cuenta. Si falta un modelo configurado para Auto, se bloquea el cambio.

Tras la confirmación, el servidor descarga el paquete firmado si hace falta. La elección se conserva al reiniciar. Puedes volver sin conexión a la versión incluida o a la anterior guardada en caché. Sin una clave de confianza solo funciona la versión incluida.

Al cambiar la versión de Pi se conservan los chats guardados de Agent. Si un modelo deja de estar disponible, elige otro para continuar la conversación.

## Disponibilidad de actualizaciones

La versión que aparece en npm puede ser más reciente que la actualización disponible para tu servidor. ColTex busca versiones nuevas cada semana. Ambos paquetes de Pi deben tener al menos 24 horas de antigüedad y superar las pruebas de compatibilidad antes de publicarse en el canal. Tu instancia comprueba el canal firmado por su cuenta. Para las actualizaciones externas, el servidor necesita acceso a GHCR y a sus servidores de descarga. Las imágenes oficiales del servidor incluyen la clave de verificación. No se necesita un gestor de paquetes ni el socket de Docker. Consulta el proceso de publicación en [Distribución del entorno de ejecución de Pi](../../../develop/pi-distribution.md).

## Actualizaciones automáticas y recuperación

Al activar las actualizaciones automáticas se programa una primera comprobación para cinco segundos después. Al reiniciar una instancia que ya las tenía activadas, se comprueban al cabo de un minuto. Las siguientes comprobaciones se ejecutan 12 horas después de terminar la anterior. Solo se instalan versiones compatibles estrictamente posteriores. Tanto las instalaciones externas manuales como las automáticas verifican la firma, el tamaño y el hash del archivo. Después inician un proceso de trabajo aislado y comprueban su funcionamiento sin conexión con una respuesta simulada antes del cambio. El proceso anterior termina las solicitudes en curso. Si la versión candidata falla, se mantiene el motor existente. Elegir una versión más antigua, la anterior o la incluida desactiva las actualizaciones automáticas.

El estado del despliegue y los archivos de las versiones activa y anterior se guardan en `DATA_DIR/cache/pi`, fuera de las copias de seguridad de los proyectos. El servidor empieza a escuchar antes de restaurar el entorno de ejecución guardado. Al reiniciar, descarta los archivos temporales y vuelve a verificar el archivo de la versión. Si la restauración falla o el proceso de trabajo activo termina de forma inesperada, ColTex usa la versión incluida y pausa las actualizaciones automáticas. Para forzar el regreso a la versión predeterminada, detén el servidor, mueve `DATA_DIR/cache/pi/state.json` a otra ubicación y reinicia. No borres los datos de los proyectos.

<!-- source-sha256: e02848eade62e8c639e449c799578f43171ed15ca0064554c215af035374436f -->
