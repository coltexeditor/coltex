# Crear un equipo de investigación

[Documentación](../README.md) · [Redactar y revisar un artículo](./writing.md)

Un laboratorio puede invitar una sola vez a sus investigadores, compartir un artículo con el grupo del laboratorio y dar a un revisor acceso solo a ese artículo. Para empezar, abre **Configuración** en el menú del avatar.

## Invitar a personas al servidor

La primera cuenta es la del administrador del sistema. En **Gestionar usuarios → Invitaciones**, crea un enlace de un solo uso, establece su caducidad y, si quieres, limítalo a una dirección de correo electrónico. Copia el enlace correspondiente a una dirección a la que pueda acceder el destinatario. Revoca los enlaces sin usar desde la misma página.

El administrador del sistema gestiona toda la instancia y puede nombrar administradores para gestionar sus propios equipos. Los administradores de equipo pueden invitar a miembros y gestionar a sus propios invitados. Quienes ya tengan cuenta pueden pasar directamente a la invitación al grupo.

## Compartir un proyecto con un grupo

1. Cualquier persona con una cuenta puede abrir **Configuración → Grupos**, crear un grupo e invitar por nombre o correo electrónico a otras personas que ya tengan cuenta.
2. Los invitados aceptan en **Grupos → Invitaciones**. Una invitación pendiente no da acceso al grupo.
3. En el proyecto, el propietario abre **Compartir**, selecciona un grupo al que pertenece, elige un rol y hace clic en **+**. También puede invitar directamente a una sola cuenta.

| Rol en el proyecto | Qué puede hacer el miembro |
| --- | --- |
| Lector | Leer, comentar, compilar y descargar |
| Revisor | Proponer además cambios de texto como sugerencias con seguimiento |
| Editor | Editar archivos directamente, gestionarlos y aceptar o rechazar sugerencias |
| Propietario | Gestionar miembros, transferir la propiedad y eliminar el proyecto |

Los nuevos miembros heredan el rol del grupo al unirse. Al salir, pierden el acceso concedido a través de ese grupo. Una asignación individual puede otorgar un rol distinto y es independiente de la pertenencia al grupo. Para retirar el acceso a una persona, comprueba tanto el grupo como su entrada individual en **Compartir**.

Los administradores pueden publicar como plantilla un proyecto de su propiedad y compartirlo con sus grupos. Así, un laboratorio puede mantener una sola plantilla de tesis y permitir que cada miembro cree un proyecto independiente a partir de ella.

## Dar acceso a la IA al equipo

Los grupos de IA controlan los modelos y los límites de uso independientemente del uso compartido de proyectos.

1. El administrador del sistema conecta un proveedor en **Configuración → Gestión de IA → Servicios de IA**. Las opciones incluyen claves de API, inicio de sesión con suscripciones compatibles y puntos de conexión alojados en infraestructura propia, como Ollama, vLLM y LM Studio.
2. En **Uso y acceso a la IA**, crea un grupo de IA, elige los modelos y asigna los miembros. Supervisa el uso por persona y fija límites diarios, semanales o mensuales. Solo el administrador del sistema puede usar el agente de IA integrado sin pertenecer a un grupo de IA.
3. Para la selección automática, configura los modelos evaluador, ligero y potente y fija el nivel de razonamiento de cada uno. El evaluador dirige las solicitudes al modelo ligero o al potente. La [guía de Pi](../operations/pi-runtime.md) explica cómo elegir el entorno de ejecución.

Se siguen aplicando los permisos del proyecto. Un lector o revisor con acceso a la IA puede hacer preguntas, pero el agente de IA integrado no puede modificar ese proyecto en su nombre.

## Administrar la instancia

- En **Cuenta** encontrarás la verificación en dos pasos y tu actividad de inicio de sesión. El administrador del sistema puede revisar los inicios de sesión de toda la instancia y cerrar sesiones en **Inicios de sesión**.
- En **Resumen** se muestra el consumo agregado de CPU y memoria del servidor de ColTex, el compilador, PostgreSQL y Valkey.
- En **Red** puedes gestionar Tailscale y Cloudflare Tunnel. En **Almacenamiento y copias de seguridad** puedes programar copias de seguridad en WebDAV con cifrado opcional. Para el almacenamiento local o compatible con S3 y las restauraciones, consulta [Almacenamiento de proyectos](../operations/storage.md) y [Copias de seguridad](../operations/backups.md).

<!-- source-sha256: b9a2db8c45a7cdd251c12fca48eacae923fae9dddec07b5d158699c1a902fcfa -->
