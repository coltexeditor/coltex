# Write and review a paper

[All docs](../README.md) · [Set up a team](./teams.md)

## Start a manuscript

Choose **New project** for a blank article or one of 60 built-in templates across 12 fields. To bring a paper from Overleaf, download its source ZIP and import it in ColTex. You can link files from other projects or URLs and organise projects with tags.

Switch between source and visual editing. Use the outline to navigate sections, drag tabs to reorder files and open **Search** to replace text across the project. The editor also supports equation previews, spelling checks, word counts and Vim or Emacs key bindings.

| Task | Shortcut |
| --- | --- |
| Open a file at a line | `Ctrl+P` or `⌘P`, then `main.tex:42` |
| Jump within the current file | In the same picker, type `:42` |
| Find a command | Type `>` in the picker or press `Ctrl+K` or `⌘K` |
| Find the cursor in the PDF | `Ctrl+Alt+J` or `⌘⌥J` |
| Return to the source | Double-click the PDF |

## Check the compiled result

**Project settings → Main document** defaults to Automatic. ColTex follows a valid `% !TeX root` directive, the open standalone document or a main document that includes the chapter. For chapters with several parents, it prefers the project default among them, then `main.tex`, then the shallowest path and alphabetical order. Select a fixed main document to use it throughout the project.

The compiler picks pdfLaTeX, XeLaTeX or LuaLaTeX from the document, or you can choose one in project settings. Builds run with latexmk in a container without network access. The PDF supports search, zoom, facing pages, a separate window and two-way SyncTeX navigation.

Click the build status below the PDF to inspect errors and warnings. The last successful PDF stays visible after a failed build. Check the raw log for detail. In **Build files**, preview, copy or download files such as `output.bbl`, or download all available files as a ZIP.

## Cite and share

- Add citations from project `.bib` files. Search Crossref and arXiv or paste a DOI or arXiv ID in **References**. Connect Zotero under **Settings → Sync services** to import and sync a library or collection.
- Use **Share** to grant [project roles](./teams.md#share-a-project-with-a-group). Discuss a line in a comment, mention a collaborator or use the project chat. In **Review**, accept or reject tracked changes. Use **History** to compare versions, save a milestone with a message or undo a version's changes.
- To work locally, create a Git token under **Sync services** and clone the project using the address in **Project settings**. Editors and owners can push to `main`. If the shared project has changed since your last pull, Git rejects the push. Pull the latest changes, resolve any conflicts and push again. See [Git bridge](../operations/git-bridge.md).
- Convert a manuscript to another journal template or export it as a PDF, source ZIP or Word document.

## Review an AI draft

Select source or PDF text and choose **Ask Agent**. Add multiple excerpts, attach an error from the compile log or quote part of a reply to follow up. Project chat is shared with collaborators. Agent conversations are private to your account. Search them by title, jump to a turn, open **Agent only** for more room or use `/compact` to summarise a long chat.

| Permission | Effect on a draft |
| --- | --- |
| Manual (default) | The agent test-compiles a private draft. In **Review**, compare **Latest changes** and **All changes**, select edits and click **Apply selected**. |
| Auto | The agent applies the draft after answering. Conflicting edits or a stopped run leave the draft for review. |
| Full access | Also allows immediate file deletion, moves and renames outside the draft. |

ColTex saves a version before applying a draft, recompiles and rolls back if the build gets worse. **Undo** is available after application.

External providers can receive prompts and relevant project content. Web search is off by default. Enabling it in the model menu sends queries to the configured search service or the model’s search tool. Switching chats or reloading turns search off. Manual review is mandatory while search is enabled and remains mandatory in a conversation that has used web content.

Use **Settings → AI skills** to create or import reusable instructions in the Agent Skills format. Invoke a Skill with `/name`. To use an external agent over MCP, create a scoped token in **Sync services** and follow **Settings → Agent**. In Manual mode, edits to existing files from MCP become tracked suggestions. New files are created directly.
