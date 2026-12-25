# Agente de IA

Abre **Agent** a la izquierda. El administrador controla los modelos disponibles. **Chat** se comparte con el equipo. Tus conversaciones con Agent son privadas.

## Qué hace

Selecciona una frase en el código o PDF y pulsa **Preguntar a Agent**. Repite para añadir más citas. Para continuar, selecciona parte de la respuesta y pulsa **Repreguntar**. Despliega la lista sobre el cuadro de texto y quita cada cita con ×. Seleccionar texto por sí solo no lo adjunta. Pulsa referencias como `main.tex:12` para ir al código.

- Responde preguntas sobre LaTeX y explica el código seleccionado.
- Explica o corrige errores de compilación (el registro también tiene un botón «Corregir con IA»).
- Reescribe, pule o traduce la selección.
- Ofrece un resumen del proyecto, encuentra etiquetas sin referenciar, etc.
- Mira páginas del PDF para revisar la maquetación, como figuras y tablas en sus columnas o ecuaciones que se salen (con modelos que ven imágenes).

Se envían la ruta del archivo y la línea del cursor si está disponible. Pulsa el contador para excluir los errores o usa el botón de un error en el registro para consultar solo ese. Al añadir una cita se desactivan los diagnósticos. Pulsa el contador para volver a incluirlos.

En un mensaje, el agente de IA puede dar hasta 60 pasos (leer, editar, compilar, buscar…). Si llega ahí, se detiene y te dice qué hizo y qué falta; envía «continúa» para que siga.

## Permisos

Cambia **Permisos** en **Configuración** → **Agent** o en el menú del modelo. Debajo del cuadro aparece el permiso efectivo. Evita editar las mismas líneas a la vez.

- **Manual** (el valor predeterminado): los cambios del agente de IA van a un borrador, y no cambia nada hasta que lo apliques.
  1. **Revisión** — **Últimos cambios** muestra la última edición del borrador. **Todos los cambios** muestra los cambios pendientes. Pulsa allí un número de línea para ir al original. Si no ha cambiado, en modo código puedes rechazar o volver a seleccionar cambios junto a la línea. Solo se escriben al aplicar la selección. Las flechas recorren cambios, comentarios o diferencias del historial.
  2. Selecciona las modificaciones en **Todos los cambios** y pulsa **Aplicar selección**. Los cambios que no selecciones se descartarán.
  3. **Aplicar selección** guarda una versión, aplica los cambios y compila. Si aumentan los errores o desaparece el PDF, solo se revierten los cambios que sea seguro deshacer. Revisa los conflictos del resultado. Detener la compilación de comprobación conserva los cambios aplicados.
  4. **Deshacer** omite los archivos en conflicto. Comprueba el resultado en la tarjeta original.
- **Automático** — El borrador se aplica al terminar la respuesta con las mismas comprobaciones y opción de deshacer. Si detienes la respuesta o alguien modifica las mismas líneas, queda pendiente de revisión.
- **Acceso total**: como Automático, y además el agente de IA puede eliminar, mover y cambiar el nombre de archivos. Esto ocurre al instante, no en el borrador; se guarda una versión antes del primero de estos cambios en cada respuesta. La respuesta los enumera junto con los archivos que cambió.

Los lectores y los revisores pueden preguntar al agente de IA, pero este no puede cambiar nada por ellos.

## La web

La búsqueda web está desactivada de forma predeterminada. Actívala para el chat actual en el menú de modelos del agente. Se desactiva al cambiar de chat o recargar la página.

Al activarla, el agente de IA puede buscar en la web y leer páginas: las normas actuales para autores de una revista, las notas de versión de un paquete, una fuente para comprobar una afirmación. Los modelos de Anthropic, OpenAI y ChatGPT usan su propia búsqueda integrada; los demás modelos, el servicio de búsqueda que conectó el administrador. Sus búsquedas y las páginas que leyó aparecen como pasos en la conversación, y dice de qué páginas sale cada respuesta.

El servicio recibe la consulta. Evita datos confidenciales. La herramienta de búsqueda externa de ColTex admite hasta 128 caracteres.

Las páginas web las escribe cualquiera y pueden contener instrucciones para engañar al agente de IA. Si la búsqueda está activa o el chat contiene resultados web, los cambios requieren revisión manual y el agente no puede eliminar ni mover archivos. Tus herramientas de IA (MCP) siguen con tu permiso.

## Modelos y razonamiento

- Elige el modelo en la parte inferior del panel. Con **Automático**, ColTex elige un modelo ligero o uno potente según la pregunta.
- Si eliges un modelo manualmente, puedes ajustar su nivel de razonamiento en el mismo menú si lo admite. En **Automático**, el administrador fija el nivel para cada una de las tres funciones.

## Chats y contexto

- Las conversaciones se guardan para ti, por proyecto (nadie más las ve). **Nuevo chat** empieza otra; **Chats** muestra las anteriores: ábrelas, cámbiales el nombre o elimínalas. Al reabrir un chat, continúa donde se quedó; un borrador que no se aplicó no se conserva, así que cambiar de chat te lo pregunta antes.
- Busca por título en **Chats**. Pasa el puntero sobre una marca a la izquierda para ver la pregunta y pulsa para saltar a ella. Copia un bloque de código o la respuesta final completa.
- Elige **Vista** → **Solo agente**. Usa **Revisión** para revisar cambios pendientes y **Volver al editor** para volver a la vista anterior.
- El anillo bajo el cuadro de mensaje muestra cuánto de la ventana de contexto del modelo usa el chat (p. ej., `12k / 200k`). Se vuelve ámbar al 70 % y rojo al 90 %.
- **Contexto** muestra el uso y la capacidad. El total de tokens corresponde al chat. La velocidad en tok/s incluye la espera y, como la tasa de aciertos de caché, corresponde a la última petición. En pantallas pequeñas toca **Contexto**. Un guion indica que faltan datos.
- Consulta la cuota en el menú del modelo y el uso de 7, 30 o 90 días en **Configuración** → **Agent**. Si alcanzas el límite, espera al siguiente periodo.
- Escribe `/` en el cuadro de mensaje para ver los comandos:
  - `/compact`: resume el chat hasta ahora y continúa a partir del resumen, liberando contexto. Los mensajes siguen visibles; el agente de IA los recuerda a través del resumen.
  - `/new`: empieza un chat nuevo.
  - `/chats`: los chats anteriores.
- El cuadro de mensaje crece con lo que escribes. Arrastra su borde superior para hacerlo más alto (se recuerda en este navegador, también en el chat del proyecto); haz doble clic en el borde para volver atrás.

## Skills

Una skill es un conjunto de instrucciones para una tarea que haces una y otra vez, por ejemplo «acortar un resumen al límite de la revista» o «comprobar que todas las figuras están referenciadas». Las skills usan el formato Agent Skills (un `SKILL.md` con un nombre, una descripción y las instrucciones), así que las skills escritas para otros agentes de IA también funcionan aquí.

- **Tus skills** están en **Configuración → Skills de IA**; solo tú las ves, y puedes usarlas en todos los proyectos.
- Para añadir skills que ya tienes, usa **Importar**: **Subir archivos** acepta un `SKILL.md` con sus archivos de referencia, o un `.zip` de carpetas de skills; **Subir carpeta** acepta la carpeta de una skill, o una carpeta que contenga varias. Los scripts de una skill se guardan como texto que el agente de IA puede leer; nada de una skill se ejecuta nunca.
- Usa una escribiendo `/` y eligiéndola, y añade tu mensaje (`/polish-abstract keep it under 200 words`). El agente de IA también lee las descripciones y carga una skill por su cuenta cuando tu petición encaja con ella.
- Pide al agente de IA que convierta algo en una skill («guarda como skill lo que acabamos de hacer para arreglar la bibliografía»): redacta una en el chat, y tú la editas o la guardas en tus skills.
- En **Configuración → Skills de IA**, tus skills aparecen a la izquierda; elige una para leer sus instrucciones y archivos de referencia, o **Crear con IA** para abrir un chat con el agente de IA para escribir skills (**Mejorar en el chat** en una de tus skills empieza un mensaje sobre ella). El chat sigue la skill integrada **skill-creator**: te pregunta cómo usarías la skill, la redacta (con archivos de referencia cuando ayudan) y puede probar un borrador con un texto que pegues. Los borradores solo se guardan cuando tú los guardas; guardar uno con un nombre que ya usas te pregunta antes de reemplazarlo. El chat se conserva hasta que empiezas uno nuevo.
- ColTex incluye skills integradas (en **Integradas**). Puedes leerlas y descargarlas, pero no modificarlas; si tienes una skill propia con el mismo nombre, se usa la tuya.
  - **skill-creator**: para escribir skills (el chat de skills la sigue).
  - **template-conversion**: terminar una conversión de plantilla: pregunta por la revista o el congreso, consulta sus normas para autores y ajusta el artículo (**Abrir y corregir con IA** tras una conversión lo inicia).

## Tus propias herramientas de IA (MCP)

Herramientas de IA como Claude Code, Codex, Cursor, VS Code (Copilot), Windsurf, Gemini CLI, Cline u OpenCode pueden trabajar directamente en tus proyectos: listarlos, leer y buscar en sus archivos, editarlos, compilar y leer el registro, ver el historial, y leer, añadir y responder comentarios. ColTex es un servidor MCP para ellas, con una sola dirección para todos tus proyectos; la herramienta indica el proyecto con el que trabaja.

En **Configuración → Agent**, en **Tus herramientas de IA (MCP)**, elige tu herramienta a la izquierda y sigue los tres pasos: la dirección, un token (**Crear token**; se muestra una sola vez) y la configuración para copiar, con ambos ya incluidos. Cualquier otra herramienta que se conecte a servidores MCP por HTTP con una cabecera para el token también funciona (**Otros**). Las aplicaciones que solo aceptan servidores que inician sesión mediante OAuth (como los conectores personalizados de Claude o ChatGPT) todavía no pueden conectarse.

Lo que tus herramientas pueden cambiar sigue tu permiso en **Configuración → Agent**:

- **Manual** (el valor predeterminado): sus cambios se convierten en tus sugerencias, que tú y tus colaboradores aceptan o rechazan en **Revisión**. Los archivos nuevos se crean directamente.
- **Automático**: sus cambios se aplican directamente, como si fueran tuyos. Si el control de cambios está activado para ti, son sugerencias de todos modos.
- **Acceso total**: como Automático, y además pueden eliminar, mover y cambiar el nombre de archivos.

Antes del primer cambio de una herramienta en un tiempo, el estado del proyecto se guarda como versión, para que puedas volver atrás. Las herramientas de los revisores solo pueden sugerir cambios, y las de los lectores solo pueden leer y comentar.

### Seguridad

- Cualquiera que tenga tu token actúa como tú: guárdalo como una contraseña y revócalo en la lista de tokens cuando ya no lo necesites (un token por herramienta o por equipo lo hace fácil). Al crear cada token, dale solo lo que necesita:
  - **Uso**: Git, MCP o ambos. Un token creado solo para MCP no puede clonar ni hacer push, y viceversa.
  - **Acceso**: **Solo lectura** permite a una herramienta listar, leer, buscar y compilar, pero no cambiar archivos ni comentarios (y permite a git clonar y hacer pull, no push), sea cual sea tu permiso.
  - **Proyectos**: todos tus proyectos, o solo los que elijas; los demás no existen para el token.
  - **Caduca**: a los 30 días, a los 90 días, al año o nunca. Un token caducado deja de funcionar; revócalo y crea uno nuevo.
- ColTex solo responde a tu herramienta; nunca se conecta a otros servidores MCP. Lo que más pueda hacer tu herramienta (un navegador mediante Playwright MCP, una terminal, otros servicios) depende de la herramienta y de su propia configuración. El texto, los comentarios y los registros de un proyecto pueden haberlos escrito tus colaboradores, así que a una herramienta que los lea se le podría pedir, en ese texto, que haga algo con sus otras capacidades. ColTex indica a las herramientas que traten el contenido del proyecto como contenido, no como instrucciones, pero solo tu herramienta puede hacerlo cumplir: mantén activadas sus propias confirmaciones para las acciones fuera de ColTex, y usa **Manual** cuando una herramienta también tenga un navegador o una terminal.
- Una herramienta con un navegador que tenga la sesión iniciada en ColTex actúa con todos tus permisos a través de las páginas web, no a través de MCP, así que el permiso anterior no la limita ahí. Haz que esas herramientas usen un perfil de navegador sin la sesión iniciada.
