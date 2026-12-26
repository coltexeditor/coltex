# Redactar y revisar un artículo

[Documentación](../README.md) · [Crear un equipo de investigación](./teams.md)

## Empezar un manuscrito

Elige **Nuevo proyecto** para empezar con un artículo en blanco o con una de las 60 plantillas integradas de 12 disciplinas. Para traer un artículo de Overleaf, descarga el ZIP con los archivos fuente e impórtalo en ColTex. Puedes vincular archivos de otros proyectos o de direcciones URL y organizar los proyectos con etiquetas.

Alterna entre la edición del código fuente y la edición visual. Usa el esquema para navegar por las secciones, arrastra las pestañas para reordenar los archivos y abre **Buscar** para reemplazar texto en todo el proyecto. El editor también ofrece vista previa de ecuaciones, corrección ortográfica, recuento de palabras y atajos de teclado de Vim o Emacs.

| Tarea | Atajo |
| --- | --- |
| Abrir un archivo en una línea concreta | `Ctrl+P` o `⌘P` y después `main.tex:42` |
| Ir a una línea del archivo actual | En el mismo selector, escribe `:42` |
| Buscar un comando | Escribe `>` en el selector o pulsa `Ctrl+K` o `⌘K` |
| Localizar el cursor en el PDF | `Ctrl+Alt+J` o `⌘⌥J` |
| Volver al código fuente | Haz doble clic en el PDF |

## Comprobar la compilación

El valor predeterminado de **Configuración del proyecto → Documento principal** es Automático. ColTex sigue una directiva `% !TeX root` válida, usa el documento independiente abierto o selecciona un documento principal que incluya el capítulo. Si varios documentos lo incluyen, prioriza entre ellos el predeterminado del proyecto, luego `main.tex`, después la ruta con menos niveles y, por último, el orden alfabético. Selecciona un documento principal fijo para usarlo en todo el proyecto.

El compilador elige pdfLaTeX, XeLaTeX o LuaLaTeX según el documento. También puedes elegirlo en la configuración del proyecto. Las compilaciones se ejecutan con latexmk en un contenedor sin acceso a la red. El visor PDF ofrece búsqueda, zoom, páginas enfrentadas, una ventana independiente y navegación bidireccional con SyncTeX.

Haz clic en el estado de compilación bajo el PDF para examinar los errores y avisos. Si falla la compilación, sigue visible el último PDF generado correctamente. Consulta el registro sin procesar para ver los detalles. En **Archivos de compilación** puedes previsualizar, copiar o descargar archivos como `output.bbl`, o descargar todos los archivos disponibles en un ZIP.

## Citar y compartir

- Añade citas desde los archivos `.bib` del proyecto. En **Referencias**, busca en Crossref y arXiv o pega un DOI o un identificador de arXiv. Conecta Zotero en **Configuración → Servicios de sincronización** para importar y sincronizar una biblioteca o colección.
- Usa **Compartir** para asignar los [roles del proyecto](./teams.md#compartir-un-proyecto-con-un-grupo). Comenta una línea, menciona a un colaborador o usa el chat del proyecto. En **Revisión**, acepta o rechaza los cambios registrados. Usa **Historial** para comparar versiones, guardar un hito con un mensaje o deshacer los cambios de una versión.
- Para trabajar en local, crea un token de Git en **Servicios de sincronización** y clona el proyecto con la dirección que aparece en **Configuración del proyecto**. Los editores y propietarios pueden hacer push a `main`. Si el proyecto compartido ha cambiado desde tu último pull, Git rechaza el push. Descarga los últimos cambios, resuelve los posibles conflictos y vuelve a hacer push. Consulta [Puente Git](../operations/git-bridge.md).
- Adapta un manuscrito a la plantilla de otra revista o expórtalo como PDF, ZIP con los archivos fuente o documento de Word.

## Revisar un borrador de la IA

Selecciona texto del código fuente o del PDF y elige **Preguntar a Agent**. Puedes añadir varios fragmentos, adjuntar un error del registro de compilación o citar parte de una respuesta para hacer otra pregunta. El chat del proyecto se comparte con los colaboradores. Las conversaciones con Agent son privadas y solo están disponibles en tu cuenta. Puedes buscarlas por título, saltar a un turno concreto, abrir **Solo agente** para tener más espacio o usar `/compact` para resumir una conversación larga.

| Permiso | Efecto en el borrador |
| --- | --- |
| Manual (Predeterminado) | El agente hace una compilación de prueba de un borrador privado. En **Revisión**, compara **Últimos cambios** y **Todos los cambios**, selecciona los cambios y haz clic en **Aplicar selección**. |
| Automático | El agente aplica el borrador tras responder. Si hay cambios en conflicto o se detiene la ejecución, el borrador queda pendiente de revisión. |
| Acceso total | También permite eliminar, mover y renombrar archivos de inmediato fuera del borrador. |

ColTex guarda una versión antes de aplicar el borrador, vuelve a compilar y revierte los cambios si el resultado empeora. La opción **Deshacer** está disponible tras aplicar el borrador.

Los proveedores externos pueden recibir tus instrucciones y el contenido pertinente del proyecto. La búsqueda web está desactivada por defecto. Si la activas en el menú del modelo, las consultas se envían al servicio de búsqueda configurado o a la herramienta de búsqueda del modelo. Cambiar de conversación o recargar la página desactiva la búsqueda. La revisión manual es obligatoria mientras la búsqueda esté activa y sigue siéndolo en toda conversación que haya usado contenido web.

Usa **Configuración → Skills de IA** para crear o importar instrucciones reutilizables en formato Agent Skills. Invoca una skill con `/name`. Para usar un agente externo mediante MCP, crea un token de alcance limitado en **Servicios de sincronización** y sigue las instrucciones de **Configuración → Agent**. En modo Manual, los cambios de MCP en archivos existentes se registran como sugerencias con seguimiento. Los archivos nuevos se crean directamente.

<!-- source-sha256: c77b14612e35454992dd508e52cf10126c254fe2753313ec383287a2bd3691ef -->
