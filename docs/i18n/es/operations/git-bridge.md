# Sincronizar proyectos con Git

[Documentación](../README.md) · [Administración del servidor](./operations.md)

Copia la URL de clonación desde la configuración del proyecto (`<your ColTex address>/api/git/<project id>.git`). Usa cualquier nombre de usuario y, como contraseña, un token personal de **Configuración → Servicios de sincronización**. Selecciona el acceso a Git y limítalo a los proyectos que necesites. Un token exclusivo de MCP no permite autenticarse en Git. Usa el gestor de credenciales del sistema operativo y evita incluir tokens en las URL.

- Para hacer clone y pull necesitas acceso al proyecto. Basta con un token de solo lectura.
- Para hacer push necesitas un token con permiso de escritura y el rol de propietario o editor. Tanto el alcance del token como tus permisos actuales en el proyecto deben permitir la operación.
- Solo se aceptan envíos a `main` con avance rápido (fast-forward). Recupera e integra los cambios hechos en el navegador antes de volver a hacer push.
- Si falla la autenticación, comprueba el uso previsto, la caducidad y el alcance del token. Revoca los tokens perdidos en **Servicios de sincronización**. Sustituye los que hayan caducado o se hayan revocado y elimina las credenciales obsoletas del gestor.

Si usas un proxy inverso, asegúrate de que admita cuerpos de solicitud grandes en `/api/git/` para poder enviar imágenes y PDF.

<!-- source-sha256: dce5b7e9262b3529db461c49a92b8a5a2fb160dc01e5cf4ab70ebaa4bdf46f55 -->
