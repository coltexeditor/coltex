<p align="center">
  <a href="https://coltexeditor.github.io/"><img src="./docs/images/coltex-social.png" alt="ColTex with the Agent panel, LaTeX source and a compiled PDF showing two paths of gradient descent." width="1000"></a>
</p>

<h1 align="center">ColTex</h1>
<p align="center">
  <strong>A self-hosted collaborative LaTeX editor with a built-in AI agent</strong><br>
  Write together in real time, discuss edits in the manuscript and check the layout in the PDF alongside it.
</p>

<p align="center">
  <a href="./README.md"><kbd><b>English</b></kbd></a>
  <a href="./readmes/zh-CN.md"><kbd>简体中文</kbd></a>
  <a href="./readmes/zh-TW.md"><kbd>繁體中文</kbd></a>
  <a href="./readmes/ja.md"><kbd>日本語</kbd></a>
  <a href="./readmes/ko.md"><kbd>한국어</kbd></a>
  <a href="./readmes/es.md"><kbd>Español</kbd></a>
  <a href="./readmes/fr.md"><kbd>Français</kbd></a><br>
  <a href="./readmes/de.md"><kbd>Deutsch</kbd></a>
  <a href="./readmes/pt-BR.md"><kbd>Português (Brasil)</kbd></a>
  <a href="./readmes/it.md"><kbd>Italiano</kbd></a>
  <a href="./readmes/ru.md"><kbd>Русский</kbd></a>
  <a href="./readmes/tr.md"><kbd>Türkçe</kbd></a>
  <a href="./readmes/vi.md"><kbd>Tiếng Việt</kbd></a>
  <a href="./readmes/id.md"><kbd>Bahasa Indonesia</kbd></a>
</p>
<p align="center">
  <a href="https://coltexeditor.github.io/">Website &amp; demo</a> · <a href="#quick-start">Quick start</a> · <a href="#configure">Collaboration</a> · <a href="https://coltexeditor.github.io/docs/">Guides</a> · <a href="./CHANGELOG.md">Changelog</a> · <a href="https://github.com/coltexeditor/coltex/issues">Issues</a>
</p>
<p align="center">
  <a href="https://github.com/coltexeditor/coltex/releases/latest"><img src="https://img.shields.io/github/v/release/coltexeditor/coltex?style=flat-square&amp;color=2563eb" alt="Latest release"></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-2563eb?style=flat-square" alt="AGPL-3.0"></a>
  <a href="https://github.com/coltexeditor/coltex/actions/workflows/ci.yml"><img src="https://github.com/coltexeditor/coltex/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

<a id="install"></a>
<a id="quick-start"></a>
## Quick start

Already invited? Open your invitation link in a browser. Only the host needs to install ColTex.

To host ColTex, use Linux or macOS with Docker, 2 CPU cores and 4 GB of memory. Allow 20 GB of free space for the standard edition.

```sh
curl -fsSL https://coltexeditor.github.io/install.sh | bash
```

Choose a language and TeX Live edition. When installation finishes, open the address shown in the terminal to create the administrator account. For remote access, use HTTPS, Tailscale or Cloudflare Tunnel.

Open `http://localhost:3690` on the host. Docker may also expose this port to the LAN. For local access only, set `COLTEX_BIND=127.0.0.1` in `.env` and run `coltex start`. Disable any tunnels and reverse proxies too.

<a id="why"></a>
<a id="features"></a>
## Writing and references

Import an Overleaf ZIP or start with one of 60 templates, including IEEE, ACM, Springer LNCS, Elsevier and REVTeX. If you change journals, convert the manuscript to the new template. Export the paper as a PDF, source ZIP or Word document.

- **Editing** — Edit LaTeX in CodeMirror or use the visual editor to insert figures and edit tables. Navigate long documents with the outline and breadcrumbs.
- **Writing tools** — Preview equations, complete LaTeX commands, check spelling and count words. Search and replace across the project. Vim and Emacs key bindings are available.
- **Navigation** — Drag tabs to reorder files. Press `Ctrl+P` (`⌘P` on Mac) and enter `main.tex:42` to jump to a line, or `>` to find a command.
- **References** — Cite entries from a project’s `.bib` files, look up a DOI or arXiv ID, or search Crossref and arXiv. Import a Zotero collection and click **Refresh from Zotero** to pull in changes.

## Compilation and PDF preview

- **Project settings** — ColTex detects the main document for the chapter you are editing. Choose a specific file to compile it every time.
- **Compiler** — ColTex picks pdfLaTeX, XeLaTeX or LuaLaTeX from the document and runs latexmk with TeX Live. You can override the engine in project settings.
- **Source and PDF** — Use SyncTeX to find a passage in the PDF or double-click the PDF to return to the source. Open the PDF in a separate window to review it on a second screen.
- **PDF** — Search the PDF, adjust the zoom or view two pages side by side. Click the build status to inspect errors and warnings, read the raw log or download build files such as `output.bbl`.

<a id="configure"></a>
## Collaboration

Follow your co-authors’ cursors as they type. Comment on a passage to keep the discussion next to the text, or use project chat to talk about the paper as a whole.

- **Invitations** — Administrators invite new members with single-use links. Team admins manage the people they invite.
- **Groups** — A lab can share a thesis template with its group. Each student starts an independent project from it. Share a paper with the same group and new members inherit the group’s role on that paper.
- **Project roles** — Give co-authors edit access and invite a colleague as a reviewer. The reviewer can suggest revisions for the authors to accept or reject. Viewers can read and comment.
- **History** — Save a version before submission. Compare it with the revised paper or undo a single revision while keeping later edits that do not conflict.
- **Git** — Clone the project with a personal token and edit locally. If someone has edited the project in the browser, pull their changes before pushing to `main`.
- **Saving and recovery** — Check that the server has saved your edits. If the connection drops, your browser may keep a recovery copy.
- **Storage & backups** — Schedule daily or weekly backups to a WebDAV folder on Nextcloud or a NAS.
- **Maintenance** — Use the ColTex CLI to check services, recover interrupted updates and diagnose startup failures.

## AI agent

Select passages in the source or PDF and ask the AI agent to revise them. It can also use the build log to diagnose errors. In Manual mode, it compiles a private draft for you to review.

- **Conversations** — Quote several passages in one question or select part of a reply to follow up. Search saved chats, jump to a turn or open the chat full screen. Check context usage and summarise a long chat with `/compact`.
- **Permissions** — In Manual mode, switch between the latest edits and all pending changes and apply just the ones you want. Auto applies the draft when the reply ends. Full access also allows immediate deletion, moves and renames.
- **Build checks** — ColTex saves a version before applying a draft and compiles again afterwards. If the error count rises or the PDF disappears, ColTex rolls back the edits it can safely undo.
- **Skills** — Save your lab’s writing conventions as a Skill called `lab-style`. Run `/lab-style` in any project.
- **Models** — Connect a provider using an API key or a supported subscription, or use your own Ollama or vLLM server.
- **Model selection** — In Auto, Judge routes each request to Light or Strong. Administrators set reasoning levels per role and can switch between tested [Pi runtimes](./docs/operations/pi-runtime.md).
- **AI groups** — Choose which models each group can use, check usage per person and set daily, weekly or monthly limits independently of project access.
- **MCP** — Connect Codex, Claude Code or Cursor with a scoped token. In Manual mode, edits to existing files appear as tracked suggestions.

Web search is off by default. Enable it for the current chat. Manual review is required while search is on and remains required if the chat has used web content.

Your server stores projects and history. TeX runs in an isolated container without network access. External AI providers can receive prompts and relevant project content. Search services receive queries.

<a id="guides"></a>
## Guides

[Read online documentation from our website](https://coltexeditor.github.io/docs/), or open **Help documentation** from your avatar menu for the version you use.

[Writing and review](./docs/guides/writing.md) · [Team settings](./docs/guides/teams.md) · [Running and maintaining](./docs/guides/maintenance.md) · [Documentation](./docs/README.md) · [Build from source](./docs/develop/building.md)

<a id="acknowledgements"></a>
## Acknowledgements

- [Overleaf](https://github.com/overleaf/overleaf) (AGPL-3.0) — ColTex ports its log parser and hints, LaTeX language support, visual editor, table editor, spell checking and word count. Every ported file is listed in [NOTICE](./NOTICE).
- [Pi](https://github.com/earendil-works/pi) (`pi-ai`, `pi-agent-core`) — connects the AI agent to model providers and runs its tool calls.
- [PilotDeck](https://github.com/OpenBMB/PilotDeck) (AGPL-3.0) — ColTex adapts its provider health checks and automatic model selection.
- [Yjs](https://github.com/yjs/yjs) and [Hocuspocus](https://github.com/ueberdosis/hocuspocus), [CodeMirror](https://codemirror.net), [PDF.js](https://mozilla.github.io/pdf.js/), [better-auth](https://www.better-auth.com), [shadcn/ui](https://ui.shadcn.com), [TeX Live](https://tug.org/texlive/).
- [Lobe Icons](https://github.com/lobehub/lobe-icons) (MIT) — provider logos. Trademarks belong to their owners and only identify the service.

<a id="license"></a>
## License

[AGPL-3.0](./LICENSE). If you run a modified ColTex for other people over a network, you must offer them its source code. Third-party code keeps its own license; see [NOTICE](./NOTICE).
