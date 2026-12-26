# Administración

El administrador del sistema ve las páginas de administración en **Configuración**, en el menú del avatar; los administradores ven ahí **Gestionar usuarios** e **Invitaciones**, para su propio equipo.

## Usuarios e invitaciones

- No hay registro público: las cuentas solo se crean con enlaces de invitación, y los proyectos solo se comparten con personas que tienen cuenta.
- Las cuentas tienen uno de tres roles:
  - **Miembro**.
  - **Administrador**: dirige un **equipo**, por ejemplo un director y sus estudiantes. Los miembros que invita un administrador se unen a su equipo, y el administrador solo gestiona a esos miembros.
  - **Administrador del sistema**: hay exactamente uno, la cuenta creada en la configuración inicial. Gestiona toda la instancia (servicios de IA, copias de seguridad, red) y ve a todo el mundo. No se puede nombrar a un segundo, así que una cuenta de administrador no puede apoderarse de la instancia.
- **Invitaciones**: enlaces de un solo uso, para un correo electrónico o (con el correo vacío) para cualquiera con el enlace, con una fecha de caducidad. Los enlaces de una invitación pendiente siguen en la lista (**Enlace**), uno por cada dirección en la que se puede acceder a ColTex (LAN, Tailscale, Cloudflare). El administrador del sistema invita a miembros o administradores y elige el **Grupo de IA** de la nueva cuenta. Los administradores solo invitan a miembros, a su propio equipo; esos miembros reciben el grupo de IA del administrador. Los administradores solo ven y revocan sus propias invitaciones.
- **Gestionar usuarios**: el administrador del sistema ve todas las cuentas, hace a las personas miembros o administradores, mueve miembros entre equipos (**Equipo** en el menú de la fila), restablece contraseñas, abre **Inicios de sesión y dispositivos** y suspende o elimina cuentas. La lista marca las cuentas **Bloqueada** y las que tienen activada la verificación en **Dos pasos**. Un administrador se ve a sí mismo y a su equipo, y solo restablece contraseñas, suspende o elimina a los miembros de su equipo. Al eliminar una cuenta se eliminan los proyectos de los que es propietaria.
- Para pasar el rol de administrador del sistema a otra persona (o recuperarlo si se pierde esa cuenta), ejecuta `coltex cli system-admin <email>` en el servidor; el administrador del sistema anterior pasa a ser administrador.
- ¿Has olvidado una contraseña, incluida la del administrador del sistema? Ejecuta `coltex cli reset-password <email>` en el servidor: pide la nueva contraseña dos veces y cierra la sesión de esa cuenta en todas partes. El titular de la cuenta recibe una notificación de lo ocurrido, y el registro del servidor (`coltex logs`) lo deja anotado.
- ¿Se perdieron el teléfono de la verificación en dos pasos y los códigos de recuperación? `coltex reset-2fa <email>` la desactiva para esa cuenta (con una notificación a su titular y una línea en el registro del servidor).

## Inicios de sesión

Solo el administrador del sistema ve **Inicios de sesión**: todos los inicios de sesión en la instancia (también los intentos con correos que no tienen cuenta), con el resultado, el navegador y el sistema, y la dirección con su ubicación. Haz clic en una persona (o usa **Inicios de sesión y dispositivos** en Gestionar usuarios) para ver sus inicios de sesión y los dispositivos en los que tiene la sesión iniciada; **Cerrar sesión** termina la sesión de un dispositivo y **Cerrar sesión en todas partes**, la de todos. Los demás solo ven los suyos, en **Configuración → Cuenta**.

ColTex protege el inicio de sesión por sí mismo, sin servicios externos. Una dirección se considera conocida para una cuenta si la cuenta inició sesión desde ella en los últimos 90 días.

- Desde direcciones desconocidas, los fallos cuentan para la cuenta, sea cual sea la dirección: a partir del tercer intento, el navegador resuelve antes un pequeño acertijo (prueba de trabajo, alrededor de un segundo, automático); tras 5 fallos, hay que esperar 15 minutos; tras 10, la cuenta queda **bloqueada** para direcciones desconocidas. El administrador del sistema recibe una notificación y la desbloquea aquí o en Gestionar usuarios (**Desbloquear**).
- Desde direcciones conocidas, cada 5 fallos suponen 15 minutos de espera, y nunca se bloquean: el titular puede seguir iniciando sesión desde donde trabaja habitualmente mientras su cuenta está bloqueada.
- Una dirección de internet que falla 20 veces en una hora, con cualquier cuenta, queda bloqueada durante un día; las direcciones bloqueadas aparecen al principio de **Inicios de sesión** con **Desbloquear**. Las direcciones de la red local o de la tailnet nunca se bloquean: varias personas pueden compartir una.

¿Te has quedado fuera tú mismo? Ejecuta `coltex unlock <email>` (o `coltex unlock <address>` para una dirección bloqueada) en el servidor.

## Servicios de IA

Al abrir **Motor de Pi** solo se lee el estado local del servidor. **Buscar actualizaciones** actualiza la lista firmada sin instalar nada. Al reiniciarse, el servidor vuelve a verificar la lista guardada. Los administradores pueden elegir cualquier versión de la lista para toda la instancia. ColTex descarga los paquetes que falten solo al confirmar el cambio.

En **Gestionar versiones**, busca por número de versión y revisa los cambios en los modelos. Confirma el cambio para seguir la descarga en el mismo cuadro de diálogo. Si lo cierras, selecciona **Ver progreso** para volver a abrirlo.

La imagen solo incluye Pi 1.2.0. Pi 1.11.0 y 1.12.0 se pueden descargar bajo demanda una vez que figuran en el índice firmado. Las solicitudes en curso terminan con la versión original. Al actualizar ColTex se conserva la versión elegida de Pi. Solo se guarda su paquete. Puedes volver sin conexión a la versión incluida. Las demás requieren una descarga. Las actualizaciones automáticas se comprueban cada 12 horas y se desactivan al elegir una versión más antigua o la incluida. Las nuevas versiones de Pi aparecen tras las pruebas y la firma. Al cambiar la versión de Pi se conservan los chats guardados de Agent. Si un modelo deja de estar disponible, elige otro para continuar la conversación.

- **Servicios de IA**: conecta proveedores con claves de API o con inicio de sesión de suscripción (Claude Pro/Max, ChatGPT, Copilot…), o tus propios servidores compatibles con OpenAI (Ollama, vLLM, LM Studio…). Las claves se guardan cifradas, los miembros nunca las ven y las solicitudes pasan por este servidor.
  - **Lista de modelos accesible** confirma el acceso a la lista. **Clave de API verificada** confirma la autenticación. La comprobación no genera texto ni realiza búsquedas. **Comprobación no disponible** indica que este método no está disponible.
  - **Endpoints autoalojados** — Elige un perfil o **Personalizado**. Introduce nombre, URL base, protocolo e identificadores de modelo. Añade la clave si hace falta. Identificadores de modelo tal como los nombra el servidor, separados por comas. Cambiar la URL elimina la clave guardada.
  - **Configuración del razonamiento** — Ajusta el **Esfuerzo de razonamiento** de cada modelo. Con el valor predeterminado, el servidor decide cómo razonar. **Personalizado** JSON — Se envían con cada solicitud al modelo. No incluyas claves ni secretos.
- Si el inicio de sesión de una suscripción termina en una dirección localhost que no carga, copia esa dirección completa de la barra de direcciones y pégala en ColTex.
- Configura los tres modelos de **Automático** y todos empiezan con la elección automática: el **evaluador** (un modelo barato y rápido) lee cada mensaje y lo pasa al modelo **ligero** (preguntas rápidas, correcciones pequeñas) o al **potente** (varios errores, cambios en varios archivos, redacción cuidadosa). Hasta que los tres estén configurados, cada persona empieza con el primer modelo que tiene permitido. Para cada función de Auto, elige el modelo y después uno de sus niveles de razonamiento.
- **Búsqueda web**: los modelos de Anthropic, OpenAI y ChatGPT buscan con su propia búsqueda integrada, sin nada que configurar. Para los demás modelos, **conecta** un servicio de búsqueda (DeepSeek, Tavily, Exa o Brave Search) y pega su clave de API; DeepSeek también puede usar la clave de un proveedor DeepSeek conectado. Algunas cuentas deben permitir antes la búsqueda integrada en el proveedor: si las solicitudes fallan, desactívala en el menú de ese proveedor y sus modelos usarán el servicio de búsqueda. La búsqueda web está desactivada de forma predeterminada. Actívala para el chat actual en el menú de modelos del agente.
- **Varios servicios de búsqueda**: conecta tantos como quieras; el que se usa aparece como **En uso**, y **Usar para buscar** en el menú de otro cambia a ese. Si quitas el que está en uso, se pasa al siguiente conectado.
- **Uso y acceso a la IA**: solicitudes y tokens del grupo y por persona. Quién puede usar qué modelos se define con los **Grupos de IA**: cada grupo permite proveedores (incluidos los modelos que se añadan después) o modelos concretos, p. ej., «Doctorandos» con el modelo potente y «Estudiantes de grado» con el ligero. Cada persona está como mucho en un grupo, elegido en la invitación o después abriendo a la persona en la lista. Los permisos individuales tienen prioridad y funcionan sin grupo. Sin ninguno de los dos, solo tiene acceso el administrador del sistema.

  Un grupo también puede limitar cuánto usa cada uno de sus miembros por día, semana o mes: tokens, coste (a precio de lista) o ambos. Un mensaje se rechaza cuando un miembro ha alcanzado el límite, hasta que empieza el siguiente periodo (días naturales, semanas a partir del lunes, meses, en la zona horaria del servidor); el mensaje que lo supera termina igualmente. El administrador del sistema no tiene límites.

  Para ajustar a una persona concreta, ábrela en la lista: en **Personalizar**, **Acceso propio a modelos** y **Límite de uso propio** reemplazan los de su grupo mientras están activados (el acceso propio también funciona sin grupo). La lista la marca como **Personalizado**.

## Almacenamiento y copias de seguridad

- Los archivos de los proyectos se guardan en el disco local o en un almacenamiento compatible con S3, según se configure al iniciar el servidor (`STORAGE` y `S3_*`). El historial, los resultados de compilación y las copias de trabajo del compilador se quedan en el directorio de datos.
- Las **copias de seguridad en WebDAV** van a una carpeta en Nextcloud, ownCloud, un NAS o cualquier servidor WebDAV. Cada copia es un archivo con la base de datos, los archivos de todos los proyectos y su historial. Prográmalas a diario o cada semana y elige cuántas conservar. Usa una contraseña de aplicación si el servidor la ofrece.
> **Cifrado** — Guarda aparte la contraseña de la copia AES-256. Sin ella no podrás abrirla. Solo las copias cifradas incluyen el secreto generado automáticamente. Guarda y restaura `COLTEX_SECRET` por separado incluso con cifrado. Si cambia el secreto, vuelve a conectar los servicios de IA y ejecuta `coltex reset-2fa <email>` para cada cuenta bloqueada por la verificación en dos pasos.
- La restauración se hace en el servidor con el comando `restore` mientras el servidor está detenido; consulta la guía de operaciones.

## Monitorización

**Resumen** — En Docker, CPU y memoria suman el servidor ColTex, el compilador, PostgreSQL y Valkey. El reloj usa la hora del navegador y avanza cada segundo. Las muestras se toman cada 10 segundos y se guardan 30 días.

## Red

**Red** muestra las direcciones en las que se accede a ColTex (las invitaciones y las direcciones de Git las usan), activa Tailscale y Cloudflare Tunnel integrados, y muestra cómo llegan las solicitudes al servidor. Consulta [Despliegue y red](#/help/deployment).
