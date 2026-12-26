# Gestionar el entorno de ejecución del agente de IA

El administrador del sistema de ColTex gestiona el motor de IA en **Servicios de IA → Motor de Pi**. La imagen del servidor solo incluye Pi 1.2.0, que funciona sin conexión y sin clave de verificación. Las demás versiones requieren una clave pública de confianza y un canal de distribución firmado. Las actualizaciones automáticas están desactivadas de forma predeterminada. La página web no permite cambiar la clave, el registro ni la URL del paquete.

## Cambiar de versión

Al abrir **Motor de Pi** solo se lee el estado local del servidor. **Buscar actualizaciones** actualiza la lista firmada sin instalar nada. Al reiniciarse, el servidor vuelve a verificar la lista guardada. Los administradores pueden elegir cualquier versión de la lista para toda la instancia. ColTex descarga los paquetes que falten solo al confirmar el cambio.

En **Gestionar versiones**, busca por número de versión y revisa los cambios en los modelos. Confirma el cambio para seguir la descarga en el mismo cuadro de diálogo. Si lo cierras, selecciona **Ver progreso** para volver a abrirlo.

Pi 1.11.0 y 1.12.0 se pueden descargar bajo demanda una vez que figuran en el índice firmado. Al elegir una versión solo se carga su catálogo público de modelos. Revisa los cambios por proveedor antes de confirmar. La comparación excluye los puntos de conexión personalizados, no contacta con los proveedores ni verifica permisos de cuenta. Si falta un modelo configurado para Auto, se bloquea el cambio.

La versión elegida se conserva al reiniciar y al actualizar ColTex. Tras un cambio correcto, el servidor elimina el paquete anterior. Siempre puedes volver a Pi 1.2.0 sin conexión. Para volver a otra versión hay que descargarla de nuevo.

Si una futura actualización de ColTex reemplaza una versión incluida que elegiste expresamente, es posible que tenga que descargar esa misma versión firmada. Si no está disponible, ColTex usa la versión predeterminada de la nueva imagen y pausa las actualizaciones automáticas de Pi.

Al cambiar la versión de Pi se conservan los chats guardados de Agent. Si un modelo deja de estar disponible, elige otro para continuar la conversación.

## Disponibilidad de actualizaciones

La versión que aparece en npm puede ser más reciente que la actualización disponible para tu servidor. ColTex busca versiones nuevas cada semana. Ambos paquetes de Pi deben tener al menos 24 horas de antigüedad y superar las pruebas de compatibilidad antes de publicarse en el canal. Tu instancia comprueba el canal firmado por su cuenta. Para las actualizaciones externas, el servidor necesita acceso a GHCR y a sus servidores de descarga. Las imágenes oficiales del servidor incluyen la clave de verificación. No se necesita un gestor de paquetes ni el socket de Docker. Consulta el proceso de publicación en [Distribución del entorno de ejecución de Pi](../../../develop/pi-distribution.md).

## Actualizaciones automáticas y recuperación

Al activar las actualizaciones automáticas se programa una primera comprobación para cinco segundos después. Al reiniciar una instancia que ya las tenía activadas, se comprueban al cabo de un minuto. Las siguientes comprobaciones se ejecutan 12 horas después de terminar la anterior. Solo se instalan versiones compatibles estrictamente posteriores. Tanto las instalaciones externas manuales como las automáticas verifican la firma, el tamaño y el hash del archivo. Después inician un proceso de trabajo aislado y comprueban su funcionamiento sin conexión con una respuesta simulada antes del cambio. El proceso anterior termina las solicitudes en curso. Si la versión candidata falla, se mantiene el motor existente. Elegir una versión más antigua o la incluida desactiva las actualizaciones automáticas.

El estado del despliegue, la lista firmada y el archivo de la versión externa activa se guardan en `DATA_DIR/cache/pi`, fuera de las copias de seguridad de los proyectos. El servidor empieza a escuchar antes de restaurar el entorno de ejecución guardado. Al reiniciar, descarta los archivos temporales y vuelve a verificar el archivo de la versión. Si la restauración falla o el proceso de trabajo activo termina de forma inesperada, ColTex usa la versión incluida y pausa las actualizaciones automáticas. Para forzar el regreso a la versión predeterminada, detén el servidor, mueve `DATA_DIR/cache/pi/state.json` a otra ubicación y reinicia. No borres los datos de los proyectos.

<!-- source-sha256: 174079f9500ac4d11da55763e0248a4da530a2afea2020aafa575512a2bc02e0 -->
