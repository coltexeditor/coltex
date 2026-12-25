# AI agent

Open **Agent** in the left rail. Your administrator controls model access. **Chat** is shared with collaborators, while your Agent chats are private.

## What it does

Select a sentence in the source or PDF and click **Ask Agent**. Repeat to collect several passages. For a question about an answer, select part of the reply and click **Follow up**. Expand the list above the input to check each excerpt or remove it with ×. Selecting text alone attaches nothing. Click a reference like `main.tex:12` in a reply to jump to the source.

- Answers LaTeX questions and explains selected code.
- Explains or fixes compile errors (the log has a "Fix with AI" button too).
- Rewrites, polishes or translates the selection.
- Gives an overview of the project, finds unreferenced labels, and so on.
- Looks at pages of the PDF to check the layout, such as figures and tables in their columns or equations that run over (with models that can see images).

The message includes the open file’s path and cursor line when available. Adding a quote turns off diagnostics. Click the error count to include them again. To ask about one error, use its button in the build log.

One message can take the AI agent up to 60 steps (reading, editing, compiling, searching…). When it gets there, it stops and tells you what it did and what is left; send “continue” to let it go on.

## Permissions

Change **Permissions** in **Settings** → **Agent** or in the model menu. The status below the input shows the permission in effect. Avoid editing the same lines while the Agent works.

- **Manual** (the default): the AI agent's changes go into a draft, and nothing changes until you apply it.
  1. **Review** — **Latest changes** shows what the Agent changed the last time it edited the draft. **All changes** shows every pending edit. Click a line number there to jump to the source. In code mode, when the source still matches the original, you can also reject or reselect edits inline. The arrows move between edits, comments in the review panel, or differences in history.
  2. Use **All changes** to select edits across the draft, then click **Apply selected**. Unselected edits are discarded.
  3. **Apply selected** saves a version, applies the edits and compiles. If errors increase or the PDF disappears, ColTex reverts what it safely can. Check the result for conflicts. Stopping the build leaves applied edits in place.
  4. **Undo** skips files with conflicting edits. Check the result card to see which changes were undone.
- **Auto** — The draft is applied when the answer ends, with the same checks and undo option. If you stop the answer or someone edits the same lines, the draft waits for review.
- **Full access**: as Auto, and the AI agent can also delete, move and rename files. These happen at once, not in the draft; a version is saved before the first one in each answer. The answer lists them with the files it changed.

Viewers and reviewers can ask the AI agent, but it can't change anything for them.

## The web

Web search is off by default. Turn it on for the current chat in the Agent model menu. Changing chats or reloading turns it off.

Once you turn it on, the AI agent can search the web and read web pages: a journal's current author guidelines, a package's release notes, a source to check a claim. Anthropic, OpenAI and ChatGPT models use their own built-in search; other models use the search service the administrator connected. Its searches and the pages it read show as steps in the conversation, and it says which pages an answer comes from.

The search service receives your query. Avoid including confidential information. ColTex limits queries to its external search tool to 128 characters.

Pages on the web are written by anyone and may contain instructions meant to mislead the AI agent. While search is on or the chat contains web results, changes require manual review and the agent cannot delete or move files. Your AI tools (MCP) keep your permission.

## Models and thinking

- Choose the model at the bottom of the panel. With **Auto**, ColTex picks a light or a strong model depending on the question.
- When you choose a model manually, you can set its thinking level in the same menu if supported. In **Auto**, the administrator sets the level separately for the judge, light and strong models.

## Chats and context

- Conversations are saved for you, per project (others never see them). **New chat** starts another; **Chats** lists the previous ones: open, rename or delete them. Reopening a chat continues it where it stopped; a draft that wasn't applied is not kept, so switching away from one asks first.
- Search **Chats** by title. Hover over a mark on the left to preview a turn, then click to jump to it. Copy a code block with its own copy button or copy the final reply in full.
- Choose **View** → **Agent only** to focus on the conversation. Use **Review** to inspect pending changes or **Back to editor** to return to your previous layout.
- The ring under the message box shows how much of the model's context window the chat uses (e.g. `12k / 200k`). It turns amber at 70% and red at 90%.
- **Context** shows tokens used and the window size. The token total covers the conversation. Output speed in tok/s includes waiting time. Speed and cache hit rate refer to the last model request. On a small screen, tap **Context** for details. A dash means no data.
- Check your allowance in the model menu. **Settings** → **Agent** shows usage for 7, 30 or 90 days. If you reach a limit, wait for the next period.
- Type `/` in the message box for commands:
  - `/compact`: summarise the chat so far and continue from the summary, freeing the context. The messages stay visible; the AI agent remembers them through the summary.
  - `/new`: start a new chat.
  - `/chats`: the previous chats.
- The message box grows with what you type. Drag its top edge to make it taller (it stays so in this browser, in the project chat too); double-click the edge to go back.

## Skills

A skill is a set of instructions for a task you do again and again, for example "shorten an abstract to the journal's limit" or "check that every figure is referenced". Skills use the Agent Skills format (a `SKILL.md` with a name, a description and the instructions), so skills written for other AI agents work here too.

- **Your skills** are in **Settings → AI skills**; only you see them, and you can use them in every project.
- **Import** skills you already have: **Upload files** takes a `SKILL.md` with its reference files, or a `.zip` of skill folders; **Upload folder** takes a skill's folder, or a folder holding several. Scripts in a skill are kept as text the AI agent can read; nothing in a skill is ever run.
- Use one by typing `/` and picking it, then add your message (`/polish-abstract keep it under 200 words`). The AI agent also reads the descriptions and loads a skill on its own when your request fits one.
- Ask the AI agent to turn something into a skill ("save how we just fixed the bibliography as a skill"): it drafts one in the chat, and you edit it or save it to your skills.
- In **Settings → AI skills**, your skills are listed on the left; pick one to read its instructions and reference files, or **Create with AI** to open a chat with the AI agent for writing skills (**Improve in chat** on one of your skills starts a message about it). The chat follows the built-in **skill-creator** skill: it asks how you would use the skill, drafts it (with reference files when they help), and can try a draft on text you paste. Drafts are saved only when you save them; saving one under a name you already use asks before replacing it. The chat is kept until you start a new one.
- ColTex comes with built-in skills (listed under **Built-in**). You can read and download them but not change them; a skill of your own with the same name is used instead.
  - **skill-creator**: writing skills (the skills chat follows it).
  - **template-conversion**: finishing a template conversion: it asks for the journal or conference, looks up its author guidelines and brings the paper in line (**Open and fix with AI** after a conversion starts it).

## Your own AI tools (MCP)

AI tools such as Claude Code, Codex, Cursor, VS Code (Copilot), Windsurf, Gemini CLI, Cline or OpenCode can work on your projects directly: list them, read and search their files, edit them, compile and read the log, see the history, and read, add and answer comments. ColTex is an MCP server for them, with one address for all your projects; the tool names the project it works on.

In **Settings → Agent**, under **Your AI tools (MCP)**, pick your tool on the left and follow the three steps: the address, a token (**Create token**; it's shown once), and the configuration to copy, with both filled in. Any other tool that connects to MCP servers over HTTP with a header for the token works too (**Other**). Apps that only accept servers signing in through OAuth (such as Claude's or ChatGPT's custom connectors) can't connect yet.

What your tools may change follows your permission in **Settings → Agent**:

- **Manual** (the default): their edits become your suggestions, which you and your collaborators accept or reject in **Review**. New files are created directly.
- **Auto**: their edits are applied directly, as your own. If track changes is on for you, they are suggestions anyway.
- **Full access**: as Auto, and they may also delete, move and rename files.

Before a tool's first change in a while, the project's state is saved as a version, so you can go back. Reviewers' tools can only suggest changes, viewers' tools can only read and comment.

### Safety

- Anyone with your token acts as you: keep it like a password, and revoke it in the token list when you no longer need it (one token per tool or computer makes that easy). Give each token only what it needs when you create it:
  - **Used for**: Git, MCP, or both. A token made only for MCP can't clone or push, and the other way round.
  - **Access**: **Read only** lets a tool list, read, search and compile, but not change files or comments (and lets git clone and pull, not push), whatever your permission.
  - **Projects**: all your projects, or only the ones you pick; the others don't exist for the token.
  - **Expires**: after 30 days, 90 days, a year, or never. An expired token stops working; revoke it and create a new one.
- ColTex only answers your tool; it never connects to other MCP servers. What else your tool can do (a browser through Playwright MCP, a terminal, other services) is up to the tool and its own settings. A project's text, comments and logs can be written by your collaborators, so a tool that reads them could be asked, in that text, to do something with its other abilities. ColTex tells tools to treat project content as content, not instructions, but only your tool can enforce it: keep its own confirmations on for actions outside ColTex, and use **Manual** when a tool also has a browser or a terminal.
- A tool with a browser that is signed in to ColTex acts with your full rights through the web pages, not through MCP, so the permission above doesn't limit it there. Let such tools use a browser profile that isn't signed in.
