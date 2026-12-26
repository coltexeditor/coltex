<h1 align="center">ColTex</h1>
<p align="center">
  <strong>Un editor de LaTeX colaborativo y autoalojado, con un agente de IA integrado</strong><br>
  Escribe en equipo en tiempo real, comenta los cambios en el texto y revisa la maquetación en el PDF que aparece al lado.
</p>

<p align="center">
  <a href="../README.md"><kbd>English</kbd></a>
  <a href="./zh-CN.md"><kbd>简体中文</kbd></a>
  <a href="./zh-TW.md"><kbd>繁體中文</kbd></a>
  <a href="./ja.md"><kbd>日本語</kbd></a>
  <a href="./ko.md"><kbd>한국어</kbd></a>
  <a href="./es.md"><kbd><b>Español</b></kbd></a>
  <a href="./fr.md"><kbd>Français</kbd></a><br>
  <a href="./de.md"><kbd>Deutsch</kbd></a>
  <a href="./pt-BR.md"><kbd>Português (Brasil)</kbd></a>
  <a href="./it.md"><kbd>Italiano</kbd></a>
  <a href="./ru.md"><kbd>Русский</kbd></a>
  <a href="./tr.md"><kbd>Türkçe</kbd></a>
  <a href="./vi.md"><kbd>Tiếng Việt</kbd></a>
  <a href="./id.md"><kbd>Bahasa Indonesia</kbd></a>
</p>
<p align="center">
  <a href="https://coltexeditor.github.io/es/">Web y demo</a> · <a href="#quick-start">Inicio rápido</a> · <a href="#configure">Colaboración</a> · <a href="https://coltexeditor.github.io/es/docs/">Guías</a> · <a href="../CHANGELOG.md">Cambios</a> · <a href="https://github.com/coltexeditor/coltex/issues">Issues</a>
</p>
<p align="center">
  <a href="https://github.com/coltexeditor/coltex/releases/latest"><img src="https://img.shields.io/github/v/release/coltexeditor/coltex?style=flat-square&amp;color=2563eb" alt="Última versión"></a>
  <a href="../LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-2563eb?style=flat-square" alt="AGPL-3.0"></a>
  <a href="https://github.com/coltexeditor/coltex/actions/workflows/ci.yml"><img src="https://github.com/coltexeditor/coltex/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

<a id="install"></a>
<a id="quick-start"></a>
## Inicio rápido

¿Ya recibiste una invitación? Abre el enlace en el navegador. Solo quien aloja ColTex tiene que instalarlo.

Para la edición estándar, reserva 20 GB de espacio libre en Linux o macOS con Docker, 2 núcleos de CPU y 4 GB de memoria.

```sh
curl -fsSL https://coltexeditor.github.io/install.sh | bash
```

Elige el idioma y la edición de TeX Live. Cuando termine la instalación, abre la dirección que aparece en la terminal para crear la cuenta de administrador. Para el acceso remoto usa HTTPS, Tailscale o Cloudflare Tunnel.

En el servidor, abre `http://localhost:3690`. El puerto también puede estar accesible en la red local. Para limitar el acceso al equipo, configura `COLTEX_BIND=127.0.0.1` en `.env` y ejecuta `coltex start`. Desactiva también los túneles y proxies inversos.

<a id="why"></a>
<a id="features"></a>
## Redacción y referencias

Importa un ZIP de Overleaf o elige entre 60 plantillas, incluidas las de IEEE, ACM, Springer LNCS, Elsevier y REVTeX. Si cambias de revista, puedes adaptar el manuscrito a la nueva plantilla. Exporta el artículo en PDF, en un ZIP con los archivos fuente o en Word.

- **Edición** — Editor de código (CodeMirror) y un editor visual con el editor de tablas y el diálogo de figuras de Overleaf, barra de herramientas, paleta de símbolos, esquema y ruta de navegación.
- **Herramientas de escritura** — Autocompletado de LaTeX, revisión de código, vista previa de ecuaciones, revisión ortográfica en muchos idiomas, recuento de palabras, búsqueda y reemplazo en todo el proyecto, y teclas de Vim o Emacs.
- **Navegación** — Arrastra las pestañas para ordenarlas. Pulsa `Ctrl+P` (`⌘P` en Mac) y escribe `main.tex:42` para ir a la línea 42 o `>` para buscar un comando.
- **Referencias** — Cita desde archivos `.bib`, pega un DOI o identificador de arXiv o busca en Crossref y arXiv. Sincroniza una colección de Zotero para mantener la bibliografía al día.

## Compilación y vista previa del PDF

- **Configuración del proyecto** — Al abrir un capítulo, ColTex detecta el documento principal que lo incluye. También puedes fijarlo en los ajustes del proyecto.
- **Compilador** — Compila con latexmk sobre un TeX Live completo. El motor (pdfLaTeX, XeLaTeX o LuaLaTeX) se elige a partir del documento, incluido el chino (ctex, xeCJK).
- **Código y PDF** — Vista previa del PDF con SyncTeX en ambos sentidos, también en una ventana aparte. Los errores de compilación se subrayan en el código, con indicaciones en lenguaje sencillo.
- **PDF** — Busca en el PDF, ajusta el zoom o lee dos páginas en paralelo. Pulsa el estado de compilación para consultar errores, avisos y el registro completo o descargar archivos como `output.bbl`.

<a id="configure"></a>
## Colaboración

Sigue los cursores de los demás, comenta un pasaje o usa el chat del proyecto. Acepta o rechaza sugerencias y compara versiones en el historial.

- **Invitaciones** — Un administrador crea un enlace de un solo uso por persona. Cada administrador de equipo gestiona a quienes invita.
- **Grupos** — El laboratorio puede compartir una plantilla de tesis con el grupo para que cada estudiante cree su propio proyecto. Al compartir un artículo con el mismo grupo, los nuevos miembros heredan el rol del grupo en ese proyecto.
- **Compartir** — Da acceso de edición a los coautores e invita a otra persona como revisora. Podrá comentar y proponer cambios. Los editores deciden qué sugerencias aceptar.
- **Historial** — Guarda una versión con una nota antes de enviar el artículo. Desde el historial puedes revertir una versión y conservar las ediciones posteriores que no entren en conflicto.
- **Git** — Clona el proyecto con un token personal y edítalo en tu equipo. Si alguien ha hecho cambios en el navegador, incorpóralos con un pull antes de enviar los tuyos a `main`.
- **Guardado y recuperación** — Comprueba que el servidor ha guardado tus cambios. Si se corta la conexión, el navegador puede conservar una copia local.
- **Almacenamiento y copias de seguridad** — copias diarias o semanales en una carpeta WebDAV (Nextcloud, un NAS…).
- **Mantenimiento** — Con la CLI de ColTex puedes comprobar los servicios, reanudar actualizaciones interrumpidas y diagnosticar fallos de arranque.

## Agente de IA

Selecciona texto en el código o el PDF y pide al agente de IA que lo revise. En modo manual, compila un borrador privado de prueba antes de que aceptes los cambios. También puede diagnosticar errores a partir del registro de compilación.

- **Conversaciones** — Cita varios fragmentos en una pregunta o selecciona parte de una respuesta para seguir preguntando. Busca chats, salta a un turno, abre el chat a pantalla completa, consulta el uso del contexto y resume la conversación con `/compact`.
- **Permisos** — En modo manual puedes alternar entre los últimos cambios y todos los pendientes y aplicar solo los que elijas. El modo automático aplica el borrador al terminar la respuesta. El acceso total permite además eliminar, mover y renombrar archivos de inmediato.
- **Comprobación de la compilación** — Al aplicar, primero se guarda una versión y se recompila. Si la compilación empeora, el cambio se revierte automáticamente.
- **Skills** — Guarda las normas de redacción del equipo como una skill y úsala en cualquier proyecto con `/lab-style`.
- **Servicios de IA** — El administrador puede conectar modelos con una clave de API, una suscripción compatible o un servidor propio como Ollama o vLLM.
- **Selección de modelo** — En la selección automática, Judge dirige cada petición a Light o Strong. El administrador ajusta el razonamiento de cada función y elige entre versiones probadas del [entorno de Pi](../docs/i18n/es/operations/pi-runtime.md).
- **Grupos de IA** — Gestiona el acceso a modelos por grupo, consulta el uso por persona y establece límites diarios, semanales o mensuales.
- **MCP** — Conecta Codex, Claude Code o Cursor con un token de acceso limitado. En modo manual, las modificaciones de archivos existentes aparecen como sugerencias de cambio.

La búsqueda web está desactivada por defecto. Al activarla en el chat se exige revisión manual. Si el chat ya usó contenido web, el requisito se mantiene al desactivarla.

Allí se guardan los proyectos y el historial. TeX se ejecuta en un contenedor sin red. Los proveedores externos de IA pueden recibir instrucciones y contenido relevante del proyecto, y los buscadores reciben las consultas.

<a id="guides"></a>
## Guías

[Consulta la documentación en línea en nuestro sitio web](https://coltexeditor.github.io/es/docs/). Para ver la ayuda de tu versión, abre **Documentación de ayuda** en el menú de tu avatar.

[Redacción y revisión](../docs/i18n/es/guides/writing.md) · [Configuración del equipo](../docs/i18n/es/guides/teams.md) · [Funcionamiento y mantenimiento](../docs/i18n/es/guides/maintenance.md) · [Documentación](../docs/i18n/es/README.md) · [Compilar desde el código fuente (EN)](../docs/develop/building.md)

<a id="acknowledgements"></a>
## Agradecimientos

- [Overleaf](https://github.com/overleaf/overleaf) (AGPL-3.0) — ColTex adapta su analizador de registros y sus indicaciones, el soporte del lenguaje LaTeX, el editor visual, el editor de tablas, la revisión ortográfica y el recuento de palabras. Cada archivo adaptado aparece en [NOTICE](../NOTICE).
- [Pi](https://github.com/earendil-works/pi) (`pi-ai`, `pi-agent-core`) — los proveedores de modelos y el bucle del agente detrás del agente de IA.
- [PilotDeck](https://github.com/OpenBMB/PilotDeck) (AGPL-3.0) — el seguimiento del estado de los proveedores y la elección automática de modelo están adaptados de él.
- [Yjs](https://github.com/yjs/yjs) y [Hocuspocus](https://github.com/ueberdosis/hocuspocus), [CodeMirror](https://codemirror.net), [PDF.js](https://mozilla.github.io/pdf.js/), [better-auth](https://www.better-auth.com), [shadcn/ui](https://ui.shadcn.com), [TeX Live](https://tug.org/texlive/).
- [Lobe Icons](https://github.com/lobehub/lobe-icons) (MIT) — los logotipos de los proveedores. Las marcas pertenecen a sus propietarios y solo identifican el servicio.

<a id="license"></a>
## Licencia

[AGPL-3.0](../LICENSE). Si ofreces una versión modificada de ColTex a otras personas a través de una red, debes ofrecerles su código fuente. El código de terceros conserva su propia licencia; consulta [NOTICE](../NOTICE).
