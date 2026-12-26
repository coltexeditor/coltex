# Architecture

## Decisions

| Area | Choice | Notes |
|---|---|---|
| Language | TypeScript everywhere | Node runs `.ts` directly via type stripping (erasable syntax only) |
| Monorepo | pnpm workspaces + Turborepo | |
| Web | React 19, Vite, Tailwind 4, shadcn/ui (Radix), motion, CodeMirror 6, PDF.js | LaTeX/BibTeX language support ported from Overleaf (`packages/latex-language`); provider logos from LobeHub (`@lobehub/icons-static-svg`, MIT) |
| API | Fastify 5 + Zod (OpenAPI at `/api/openapi.json`, signed in) | |
| Realtime | Yjs + Hocuspocus 4 (in the API process, `/api/collab`), y-codemirror.next | One WebSocket per page multiplexes the project doc and the open file |
| Database | PostgreSQL 18 + Drizzle (migrations in `apps/server/drizzle`, applied at startup) | |
| Queue | Valkey + BullMQ | |
| Auth | better-auth 1.7, email+password, sign-up disabled, admin plugin | argon2id hashing; first-run setup + single-use invites; telemetry off; OIDC later |
| Storage | Local disk (default) or S3-compatible | `ProjectStore` interface in `apps/server/src/storage` |
| Backup | WebDAV target (DB dump + project files + history bundles) | `apps/server/src/backup`, restore via `src/cli.ts` |
| History / Git bridge | One bare git repo per project, `git http-backend` | |
| AI | Pi (`@earendil-works/pi-ai`, `pi-agent-core`; formerly `@mariozechner/*`) behind our own harness | API keys, subscription sign-in and OpenAI-compatible endpoints, admin-managed |
| Proxy | Caddy (optional compose profile) | |
| License | AGPL-3.0 | Ported Overleaf code tracked in `NOTICE` |

## Accounts and permissions

- **First run**: `GET /api/setup` reports `needsSetup` while there are no
  users. `POST /api/setup` creates the first admin, guarded by a Postgres
  advisory lock.
- **Invites**: admins create single-use links (`/#/invite/<token>`),
  optionally bound to one email. Only the SHA-256 of the token is stored.
  Redeeming claims the invite atomically before the account is created.
- **Sessions**: better-auth cookie sessions. The session secret comes from
  `COLTEX_SECRET`, or is generated once into `DATA_DIR/.secret`.
- **Project roles**: `owner` > `editor` > `reviewer` > `viewer`
  (`project_members`, as in Overleaf). Viewers can read, compile, ask the
  assistant and take part in comment threads. Reviewers can also type, but
  only as tracked suggestions (enforced by the server, see below). Editors can
  change files and settings, accept or reject suggestions, switch track
  changes, and apply the assistant's drafts. Only owners can share, transfer
  ownership, or delete. Non-members get 404. Changing or removing someone's
  role closes their open collaboration connections, so they reconnect with
  the new rights.
- **Sharing is with accounts only** (no email is ever sent, no share links).
  Owners add people who have an account on the server, found by name or email
  (`GET /api/users/search`, suspended accounts left out). New accounts come
  from single-use invitation links created by admins or by inviters (members
  who may invite members only); admins also pick the new account's role and
  AI group.
- **How Overleaf CE does it** (for comparison): admins create accounts at
  `/admin/register` and get a set-password link to pass on. Project invites go
  by email (an existing user also sees an in-app notification). Link sharing
  (read-only / read-and-write token links) works without email.
- **Profile photos** are optional. The browser crops and scales an image to
  128 × 128 pixels before upload. The server encodes the RGBA samples as a
  PNG in `user_preferences`. Signed-in clients get colours and version IDs
  from `/api/users/avatars` and load pictures by version as needed. Removing
  the photo restores initials and preserves the collaboration cursor colour.
- **User deletion** cascades in the DB; a better-auth `user.delete` hook also
  removes the files of projects the user owned.
- **The project list** works like Overleaf's. Archive and trash are each
  member's own (`project_members.archived_at` / `trashed_at`, at most one is
  set). Archived and trashed projects only appear in their own views, and the
  trash is the only place to delete for good: owners delete for everyone,
  other members leave. Tags (`tags`, `project_tags`) are per user and never
  shown to others; leaving a project drops your tags on it. Copying a project
  (`POST /projects/:id/copy`, any member) gives the copier a new project with
  the files and settings, but not the members, history or comments.

## Files

`ProjectStore` exposes files plus folders (empty folders included). Every
mutation goes through a typed path API:

- `PUT files/*` writes a file. `?create=true` refuses to overwrite it (409).
- `POST folders` and `DELETE folders/*` create and delete folders. Delete is recursive.
- `POST move {from, to}` moves or renames a file or folder. It never
  overwrites (409), refuses to move a folder into itself (400), and allows
  case-only renames on case-insensitive filesystems. The project's main
  document follows the move.

File downloads go out with their real image type and with
`Content-Security-Policy: sandbox` plus `nosniff`, because project files are
user content (an SVG must never run script on the app's origin).

**Linked files.** A visible editor checks up to 16 links at a time, starting
a new pass after 15 seconds. The server checks access to the source and
uses a storage version to skip unchanged project files. URLs have a
separate ten-minute interval. Older URL links require a manual refresh
before the first automatic request. A PDF link follows the latest known
successful main build without launching a compiler. The in-memory list
holds up to 256 projects, so after a restart a PDF may need a new build
or a manual refresh. When a source changes, the server compares the local
content with the last synced hash under the project lock. Overwriting a
conflict requires confirmation for that specific pair of revisions.

Hovering or focusing a link to a project file compares the saved copy with
the source under the viewer's own permissions. The read-only status endpoint
does not refresh a link, request a URL, or trigger a build. Without a reliable
comparison, the tooltip reports an unknown status or an access problem.

## Import / export

`POST /api/projects/import?name=` takes a zip body (`application/zip`, up to
`MAX_IMPORT_MB`).

- **Limits**: entry count, per-file size, and total expanded size are checked
  against the bytes actually read.
- **Rejected**: unsafe paths (`..`, absolute) and encrypted entries reject the
  whole archive.
- **Skipped**: symlinks and clutter (`__MACOSX`, `.DS_Store`, `.git`). A single
  wrapping folder is stripped.
- **Main document** selection shares the editor's source parser and inclusion
  graph in `packages/shared/src/tex-roots.ts`. Import scans the first 64 KiB
  of each `.tex` or `.ltx` file. It prefers `main.tex` among candidates and
  recognizes top-level wrappers that set options before loading a document
  with `\input`. The editor keeps a project wrapper when editing its body.
  A manually pinned source takes precedence while it exists.
- **Engine**: imported projects get `auto`, like new ones (see below).

### Engine detection

A project's compiler setting is `auto` (the default) or an engine. For
`auto`, `engineFor` (`apps/server/src/projects/engine.ts`) picks the engine
at each build, so it follows the document as it changes: `% !TEX program`,
then `latexmkrc` `$pdf_mode`, then what the preamble loads, following its
`\input`s and the project's own `.sty`/`.cls` files (fontspec/ctex/xeCJK/
unicode-math or a ctex class → XeLaTeX; luacode/luatexja → LuaLaTeX; else
pdfLaTeX). `CompileJob` always carries a concrete engine; the worker forces
a rebuild when it changes.

`GET /api/projects/:id/download.zip` streams the sources, including empty
folders, with an RFC 5987 filename so non-ASCII names survive.

## Editor language support

`packages/latex-language` ports Overleaf's source-editor language layer: the
Lezer LaTeX and BibTeX grammars, highlighting, folding, indentation, close
brackets, and completions. Completions cover commands, environments
(snippets), `\ref`, `\cite`, `\usepackage`, `\documentclass`, `\input`,
`\includegraphics`, and bibliography styles, plus commands and environments
defined in the open document.

Project-wide metadata (labels, bib keys, packages, the file tree) comes from
`useProjectMetadata` in the web app. It groups stale sources into batches of
up to 32 files and 512 KiB of source text. Two concurrent requests use up to
three storage reads each. Larger or omitted files are read individually.
The editor discards late responses if the text has changed. Each editor
keeps a `MetadataCache` of labels, packages and citation keys by file.
An edit to a bibliography, `\label` or `\usepackage` triggers a rebuild
that reuses unchanged files and drops deleted ones. Quick open searches
all paths and renders results in batches of 60, plus recent files.

**Editor toolbar** (`components/EditorToolbar.tsx`): undo/redo, heading level,
bold/italic, maths, the symbol palette, link, cross-reference, citation,
comment, figure, table (size picker) and lists with indentation, as in
Overleaf. The commands are Overleaf's (`packages/latex-language/src/extensions/toolbar`).
The symbol palette (about 230 symbols in five categories, searchable by
command or name, with recently used ones first) is ColTex's own, because
Overleaf's palette is not part of Overleaf CE.

**Visual editor** (`packages/latex-language/src/extensions/visual`): Overleaf's
visual mode, switched per browser from the toolbar (Code | Visual) without
rebuilding the editor. It decorates the LaTeX source (headings, title block,
lists, figures, footnotes, references, maths), so collaboration, track
changes, comments and spell checking keep working on the same text. Maths is
typeset with KaTeX (the preamble's \newcommand/\DeclareMathOperator become
macros) instead of MathJax; figures show project images and, through pdf.js,
PDF figures. Not ported yet: the table generator (tabulars stay as source) and
the figure editing dialog.

**Spell checking** (`apps/web/src/spelling`) is Overleaf's: Hunspell compiled
to WebAssembly runs in a Web Worker, and a CodeMirror extension checks the
plain-text parts of the visible LaTeX (the syntax tree's `Normal` nodes),
underlines misspellings and offers suggestions on right-click. CJK text is
never checked (Hangul only with the Korean dictionary). The language is a
project setting (`projects.spell_check_language`, '' = off) that editors
change from the project menu. Each user has a dictionary of learned words
(`learned_words`, `/api/me/dictionary`, managed under Settings →
Dictionary) that applies in all their projects. A correction is an ordinary
edit, so a reviewer's correction becomes a tracked suggestion. The 72
dictionaries (Overleaf's `overleaf/dictionaries`, about 270 MB) are fetched by
`apps/web/scripts/dictionaries.ts` (pinned SHA-256) into `apps/web/vendor`
and copied into the build; the browser downloads only the project's language.

**Word count** (`packages/latex-language/src/word-count`) is Overleaf's
client-side count: it parses the main file and the files it `\input`s or
`\include`s and counts words and characters in the text, headings, abstract,
captions, footnotes and the rest, plus inline and display maths, honouring
`%TC:ignore`. ColTex adds a count of CJK characters per part. The sources come
from `GET /api/projects/:id/sources`, which flushes live edits first.

## Real-time collaboration

```
browser ──ws /api/collab──▶ API process (Hocuspocus)
   ├─ <projectId>/~project   presence (who, which file) + meta.treeVersion
   └─ <projectId>/<docId>    one Y.Doc per text file, Y.Text "content"
                                │ debounced (2 s, max 7.5 s) under a per-project lock
                                ├─ write text to disk (canonical for compile/export)
                                └─ save Yjs state in project_docs.state
```

- **Identity**: `docId` (`project_docs`) is stable across renames and moves.
  The path is just a column.
- **Loading**: apply the saved Yjs state, then diff the on-disk text into it
  as edits. Files changed outside the editor (upload, import, AI) merge, and
  reconnecting clients never duplicate text.
- **API writes** to an open file are diffed into the live document, too.
- **Tree mutations** (move, delete, write) run in `collab.mutate()`, which
  flushes open documents first and excludes debounced writes. A store can't
  land on a moved path or resurrect a deleted file.
- **Compile and download** flush open documents to disk first. A saved
  document skips the disk read and Yjs encoding until its next update,
  including a comment or review change. The API captures text and Yjs state
  together. An edit during a write or a failed write invalidates the saved
  marker, so the next flush retries with the latest state.
- **Connection admission**: each incoming sync update must pass a live
  session check before the server acknowledges it. A database outage holds
  the ordered message queue for a bounded retry. A persistent outage closes
  the transport so that the provider can reconnect with fresh credentials.
  A revoked session cannot rejoin. Transport acknowledgement alone never
  marks the document as saved.
- **Maintenance**: the deployment command controls the server through a
  private container socket. The browser can only read the phase. Each
  connected writer must finish its last local change, wait for a matching
  save receipt and answer the pause request on its own connection. The
  server then flushes documents and pending history before stopping.
  An unresponsive writer, storage failure or busy job can abort the update.
- **Auth**: the session cookie on the upgrade request (or a cookie string as
  the provider token for non-browser clients). Viewers' connections are
  read-only on the server. Session revocation disconnects the affected sockets.
  Account suspension or deletion closes all of the user's connections.
  Device revocation also ends its event streams and running assistant turns.
  The server reconciles live sessions with PostgreSQL every two seconds,
  including after command-line resets, and checks again before writes.
  Suspension and administrator password resets (web or CLI) revoke Git and MCP tokens. Both reset paths change the password and revoke sessions and tokens in one transaction.
  Signing out of one device preserves separately issued tokens.
  Reviewer edits inside another author's suggested text need their own tracked
  range. Rejection removes proposed insertions before restoring deletions,
  independent of the order in which Yjs replicas received the records.

## Compile pipeline

```
web ──POST /api/projects/:id/compile──▶ server ──BullMQ job──▶ compiler worker
                                                               │ sync sources → /work/<id> (keeps aux files)
                                                               │ latexmk -jobname=output (timeout, nonstopmode)
                                                               │ snapshot allowed outputs → /data/outputs/<id>/<build>
                                                               ▼ parse logs → diagnostics
web ◀──────────── CompileResult (status, files, diagnostics) ─ server
```

The API removes completed jobs after reading the result. A small fallback
in each queue covers jobs that finish before the listener attaches. BullMQ
reaps orphaned results on subsequent completions (64 jobs or five minutes)
and trims each event stream to approximately 512 entries. Build files have
their own retention policy on disk.

For the AI agent's page previews, BullMQ carries a completion marker.
The worker stores the PNG under a job-specific Valkey key for at most
60 seconds. The API reads and deletes it in one operation and encodes it
for the agent. During a rolling upgrade, if either side lacks this
protocol, the worker returns the image inline as before.

`OUTPUT` in `@coltex/shared` lists the PDF, SyncTeX data and the `TEXT_OUTPUT`
files available from **Build files** below the PDF. The worker snapshots regular files
only. For incremental builds it checks TeX's `output.fls` recorder to distinguish
reused auxiliaries (such as a bibliography) from stale files in the work cache.
The recorder stays private. Both windows use the log result's build ID even
when the on-screen PDF belongs to an earlier successful build. The `output.bbl` preview
in **Build files** distinguishes a complete `thebibliography`
environment from biblatex data and never edits the manuscript.

**Raw log** opens the build's `output.log` in the same read-only CodeMirror
preview as **Build files**. Each footer button toggles its own panel. The
preview requests the first 2 MiB with HTTP Range.
Readers can append another chunk or load the rest. Find searches the loaded
text. Copy all completes the read before writing to the clipboard. These
requests have no bearing on log parsing or downloads. The server streams
individual files directly and builds `build-files.zip` on demand from the
available `TEXT_OUTPUT` files of that build. Both download paths require
project read access.

**Project settings → Main document** saves the selection for the project.
`autoRoot` defaults to true. A fixed selection always builds that main file.
`rootFile` remains a concrete path for builds outside the editor. Returning
to Automatic selects a stable default, preferring `main.tex`, then the
shallowest path and finally lexicographic order.

`lib/compile-target.ts` indexes document classes and document environments in the source cache,
skipping comments and verbatim examples. Automatic follows a valid relative
`% !TeX root = ...` directive first, then the active standalone document.
For chapters it walks the reverse graph of literal input, include and
subfile commands. Among owners the project default wins, then the same
path ordering as above. A fragment without a known owner falls back to
the default. Invalid directives fall through to ordinary detection.
Dynamic TeX macros are not evaluated.

The optional `rootFile` on a compile request selects the source for engine
detection and compilation. It is part of the queue key and the response.
It does not change project settings. Editing during a build or switching
away from the displayed PDF's root marks the preview out of date in both
the editor and the detached PDF window.

Compile options, as in Overleaf's compile menu, are kept per project in each
browser (`lib/compile-settings.ts`):

- **Auto compile**: the editor builds 2 s after the last edit (at most 8 s
  after the first while typing goes on). Anyone's edits count, so a reader's
  PDF follows the authors. The editor also builds once when a project opens.
- **Draft mode**: `latexmk -usepretex` passes `draft` to graphics/graphicx,
  so images become boxes.
- **Stop on first error**: `-halt-on-error`. Such a build has no PDF; the
  worker only reports a PDF that the run wrote (or when latexmk found
  everything up to date), and the editor keeps showing the last PDF.

latexmk doesn't notice when only its own options change, so the worker keeps
the last options in `.coltex-build-options` in the compile directory and adds
`-g` when they differ. Switching roots also clears the incremental working
directory to avoid reusing another document's `output.aux` or `output.bbl`.
Completed build snapshots have a separate lifetime.

The server runs one build per project at a time (`CompileCoalescer` in
`routes/compile.ts`). Requests with the same options that arrive during a
build share the next one, which starts when the current one ends and so
includes every edit made until then. This keeps auto compile from several
collaborators to one build at a time per project.

SyncTeX lookups use a second queue (`synctex`), so they never wait behind
compiles. The worker runs `synctex view` (source → PDF boxes) or `synctex edit`
(PDF point → source) against a build's `output.pdf` and `output.synctex.gz`,
and returns paths relative to the project. Coordinates are big points from
the page's top-left; a box spans `v - height … v`.

The compiler container has no internet access (`backend` network is
`internal`), a read-only root filesystem, memory/pid limits, and
`no-new-privileges`. Shell escape stays at TeX Live's default restricted mode.

A build is untrusted code all the same: TeX reads any file it can (TeX Live
made `openin_any` a no-op), LuaTeX has Lua's `io` and `lfs`, and latexmk runs
a project's `latexmkrc`, which is Perl. So builds are kept apart by Unix
users (`services/compiler/src/sandbox.ts`). The worker runs as root in the
container with six capabilities (`SETUID`, `SETGID`, `CHOWN`, `DAC_OVERRIDE`,
`FOWNER`, `KILL`) and starts every program of a build (latexmk, pandoc,
synctex) as a user of the project's own, with no capabilities, a process
limit and an environment without the worker's settings:

- `data/projects` is the server's and `0700`: the worker copies a project's
  sources into its compile directory with mode `0710`. The worker reserves
  a distinct UID and group per project, resolves collisions and reapplies
  ownership before starting the queues. The output reader uses a separate
  UID and the project group. The parent `/work` has mode `0711`.
- `data/outputs` is `0711`; each project's outputs belong to the server's
  user and are readable by the project's group only (SyncTeX runs as the
  project);
- the worker drains project processes while holding the project lock.
  It discards caches containing links or special files before reading
  metadata or copying a trial. Source synchronization publishes files
  by rename and validates manifest paths before removing obsolete sources.
- Valkey, which shares the `backend` network, has a password
  (`VALKEY_PASSWORD`) that builds never see.

The compiler image stores Biber's unpacked files under `/opt/biber-par`
as read-only files. For each invocation, `bin/biber` links these files into
a private directory owned by the project's user so PAR can write its own
`inc.lock`. The worker removes that directory after latexmk exits. TeX Live
lookups for the AI agent run as a user of their own.

## AI harness principles

1. The agent never writes files directly; it proposes diffs the author reviews.
2. A git snapshot is taken before applying any AI change (one-click rollback).
3. Every applied change is verified by recompiling; more errors than before = failure.
4. Deterministic tools first (log rules, template adapters); the model handles the rest.

## Pi runtime updates

The server bundles `pi-agent-core` and `pi-ai` at 1.2.0, the same version as
ColTex v0.0.6. Pi 1.11.0 and 1.12.0 are optional signed downloads.
The admin page reads local runtime status once on entry. A manual check or
an opted-in scheduled check refreshes the signed index and npm metadata.
Selecting a version fetches public model IDs for comparison. A confirmed
switch downloads the selected package. The server keeps the active
archive until the replacement passes verification and starts in a separate
Node process. The previous archive is then discarded. ColTex upgrades
restore the selected version independently of the image default. Only
the bundled runtime is always available for offline fallback. Runtime API
v1 (`apps/server/src/ai/runtime/wire.ts`) carries the provider catalog, auth
interactions, model requests and turns. The host supplies the transcript and
an allowed set of tools for each turn. It checks each tool call and runs the
approved arguments itself. Saved chats and their model transcripts remain
in PostgreSQL across upgrades, version switches and rollbacks. Project access, draft review, history, quota,
credential storage and Skills remain in ColTex. A disconnected turn cannot
auto-apply its draft. The bundled pair never needs a download.

A worker has an empty environment, read access to its own files,
network access for providers and a private IPC channel. The Node permission
model limits accidental access; it is **not** a sandbox for untrusted code.
A runtime handles model credentials and user content, so the signing key and
the publishing workflow are part of the server's trust boundary. See
[Pi runtime distribution](./pi-distribution.md) for the release gates and [Managing the AI agent runtime](../operations/pi-runtime.md) for recovery.

## AI assistant

The assistant is a general helper, not only a fixer: LaTeX and package
questions, questions about the project's own files, writing and translation,
compile errors, and conversions. Every member can use it. Editors get the
drafting tools (`edit_file`, `create_file`, `revert_file`, `compile`) and can
apply. Viewers and reviewers get a read-only toolset, and apply/undo answer 403.

**Reference library**: `texlive_source` and `texlive_doc` read or search the
installed TeX Live (package `.sty`/`.cls`/`.bst` sources via `kpsewhich`, and
package manuals via `texdoc` + `pdftotext`, cached in the work volume). The
lookups run in the compiler container on their own queue (`texlive`), with
validated names and no shell. The compiler image comes in two editions
(`COLTEX_EDITION`): `standard` (default, `texlive/texlive:latest`, the full
scheme without manuals and sources, about 9 GB) and `full`
(`latest-full-doc-src`, about 20 GB). Both are pinned by digest
(`TEXLIVE_YEAR`, `TEXLIVE_STANDARD`, `TEXLIVE_FULL` in the Dockerfile) and move
to each year's TeX Live release, within a year only for a serious security fix.
The image's layers are the system, TeX Live in parts, then Node and the worker,
and builds share a registry cache (`buildcache-<image>-<platform>` tags beside
the compiler's), so unchanged layers come out the same and an update that keeps
TeX Live downloads only the last ones. `coltex update` compares the pinned image
with the running compiler's `org.coltex.texlive.*` labels and says when an
update brings a new TeX Live. Workers report which edition they are; without
manuals the assistant isn't offered `texlive_doc` and its prompt says so.

**Configuration** (`apps/server/src/ai/service.ts`, admin page): every Pi
built-in provider is registered. Admins connect providers with an API key or
a subscription sign-in (OAuth: Claude Pro/Max, ChatGPT, Copilot, …), or add
OpenAI-compatible endpoints (Ollama, vLLM, …). An endpoint can use Chat
Completions or Responses. For Chat Completions, an explicit thinking
format can select reasoning effort, a chat template switch or DeepSeek.
Service presets suggest a format independently of the protocol. The model
default applies until the user makes a choice. Custom JSON instead supplies
fixed fields to every model request for the endpoint, including routing.
It disables the per-model effort control. The server validates the object
and refuses collisions with the request body. These fields are ordinary
settings. Never enter credentials in them. Optional keys are
write-only in settings and cleared when an endpoint is removed or its base
URL changes. One credential per provider,
shared by the instance. Credentials live in `ai_credentials`, AES-256-GCM
encrypted with a key derived (HKDF) from the instance secret. Writes take a
Postgres advisory lock, so OAuth refreshes are serialized. Pi's interactive
login callbacks (prompts, auth URLs, device codes) are bridged to the admin
page by polling (`/api/admin/ai/logins/:id`). For OpenRouter, ColTex omits
the loopback callback URL to select headless sign-in. The administrator
pastes the one-time code, and Pi handles the PKCE exchange.

Opening AI services or reconnecting a provider checks connectivity without
generating text. The server measures time to response headers on a read-only
request, validates the response shape and discards the body. OpenRouter
uses the authenticated key endpoint. A model-list check confirms only that
the catalog is reachable. Unsupported providers show no latency. Checks
never alter routing health, usage or the model catalog supplied by Pi.

Settings (Auto's models,
default access, custom endpoints) are a JSON row in `app_settings`. There is
no default model: people start on Auto, or on the first model they may use
while Auto isn't set up. There is
no on/off switch: the assistant is available once a provider is connected.

**Access and choices**: an access policy is `all`, `none`, or `selected`
providers (every model of each, including ones added later) plus single
models. `defaultAccess` applies to everyone without a row in
`ai_user_access`; admins can always use every model. In the editor, people
pick a model from those they may use and a thinking level from the ones pi-ai
lists for that model (`getSupportedThinkingLevels`: some models only switch
thinking on or off, some have no `minimal`, some add `xhigh`/`max`). The pick
is saved in `ai_preferences` and also sent with each message; the server
checks it against the policy and clamps the level (`clampThinkingLevel`). A
saved pick that is no longer allowed falls back to the default model, then
to the first allowed one.

**Usage**: each model response is a row in `ai_usage`. The usage & access
page shows totals, a per-day series and a per-model breakdown for everyone or
one person (`/api/admin/ai/usage?userId=`), and everyone's usage with their
access rule (`/api/admin/ai/users`).

**Auto model choice and recovery**

The judge classifies each message as light or strong. The first Auto
request in a project chat also asks for a short title in the same reply.
Routing reads only the part before the title. Manual model selection and
missing or invalid titles use a local first-sentence fallback. Renaming
updates the heading and history without altering any message. Project
skill commands follow these rules. The separate skills workshop and
compaction never request a title. The workshop uses the local first
sentence and keeps one conversation per person. Its composer, reply
excerpts, turn navigation and usage metrics are shared with the project
Agent. Only Skill tools are available and saving a draft requires an
explicit action. Short follow-ups keep
the previous tier. The judge can flag a need for PDF page images or web
access. Quoted PDF text alone does not require an image model. ColTex checks
the estimated input size against known context windows and checks tools
against each model's available capabilities. Pi has no uniform tool support
flag, so a model that explicitly rejects tools is skipped for tool requests
for one minute. It can still classify messages.

The admin picker and server use `autoThinking` for the active Pi catalog.
Judge defaults to Off or the lowest available effort. Light prefers Medium,
then Low, Minimal and High. Strong uses the highest supported level up to
High. Models with no adjustable reasoning use Off. Auto excludes Extra high
and Max, including saved overrides. A model requiring one of those levels
is ineligible. Default leaves the override unset. Other supported explicit
overrides take precedence, including Off. Manual model settings are separate.

The health tracker in `ai/health.ts` counts model and provider failures
separately. Three consecutive failures suspend the affected model or service
for one minute. Request errors and user cancellation do not count. Unknown
errors and billing failures do not trigger a second answer attempt.

Only the configured Light and Strong models can answer in Auto. Light can
advance to Strong if it lacks a required capability or fails before any
visible answer or tool activity. The alternate must be distinct, available,
authorized and compatible, and a shared service outage rules out other models
at that service. Strong never falls back to Light. A manual selection stays
fixed. The agent restores the transcript and recalculates tools and review
requirements for the second attempt. Both calls count towards usage.

Auto requests disable SDK retries where supported. Each turn allows one
classification and at most one replacement answer attempt. Stop covers the
judge, the agent, the skills chat and compaction. A judge timeout defaults
to Strong. A user stop ends the turn.

**Edits and turns**: `edit_file` matches old_text exactly, then with quotes
(curly and TeX) and whitespace normalised (`ai/match.ts`), never guessing
between several matches. Each turn ends with a card listing what it changed
in the draft (+/− lines); the review can show the latest turn's diff or the
whole draft.

**Replies** are rendered as Markdown (react-markdown with remark-gfm and
remark-math, no raw HTML) with maths through the same lazily loaded KaTeX as
the chat (`lib/katex.ts`). `\(…\)`, `\[…\]` and one-line `$$…$$` are rewritten
first so display maths is a block of its own.

**Sessions** (`ai/session.ts`) keep one active conversation per user and
project in memory. A restart or six hours of inactivity drops the active
session and its draft. The database keeps the latest 50 saved conversations
per user and project. Opening one loads the full history. Title search runs
on that user's list, and turn navigation anchors to saved user message IDs.
Every member can ask and editors also get the drafting tools.

The client posts messages and follows a server-sent event stream. A full
snapshot on connection precedes item upserts, text deltas, draft changes,
the effective turn permission and phase changes. The UI reports Thinking
only on reasoning events. The phase event carries no reasoning content.
Tool steps identify the current action. A reader who jumps to an earlier
turn stays there while the reply streams.

The temporary Agent only layout keeps the editor and PDF mounted and
inert. The Agent session, unsent composer text, reading turn and review
decisions live above the sidebar. A single header groups Back to editor,
the chat title, New chat and Chats, including during review. Each turn
marker previews its question in place. The focus transcript can be
scrolled by wheel, touch, keyboard or turn markers without a visible
scrollbar. The sidebar uses the same thin, draggable scrollbar as the
file outline. Both layouts keep the model picker inside the composer
with permission and web search controls in its menu.

The wide focus footer shows effective permission, speed, conversation
tokens, cache hit rate and context usage against capacity. Below 768 px,
only permission and context remain. Hovering over or tapping context
shows the conversation total and the last request metrics. The sidebar
keeps its existing context tooltip.
Conversation tokens sum reported input, cache reads and writes, and
output across assistant messages in its transcript. Compaction saves
a subtotal before replacing those messages. Missing usage or an older
summary without a subtotal makes the total unavailable. Separate routing
and summarisation calls are excluded. Speed (including wait) and cache
hit rate describe the last request. Context measures current occupancy.

Agent replies support copying a single fenced
block or display formula from the Markdown parser, a simple quotation
from its rendered text, or the complete reply as Markdown.

Ask Agent pins the exact source excerpt with its file and inclusive line
numbers. PDF excerpts and follow-ups on selected reply text use the same
ordered list. Selecting text alone does not attach it. The composer shows
one summary row that expands to the full excerpts with individual removal
buttons. Only explicitly attached excerpts go into the message,
up to 32 quotes and 50,000 characters total. A failed send keeps the draft.
Older clients can still send a single selection and a PDF selection. Auto
routing metadata appears below the last reply of each turn.

The sidebar composer footer shows just the permission and Context. Thinking
levels and usage limits are in the model picker. A reached limit is also
shown above the input.

The Context tooltip uses the last Agent model request in the transcript,
including when reopening a chat. The cache hit rate divides cache reads
by all input tokens (uncached input, reads and writes), excluding output,
Auto routing and earlier calls. Pi defaults absent cache counters to zero.
The bundled adapter and runtime preserve an explicit zero from supported
provider events. With no evidence of a reported count or no valid input
total the cache metrics are unavailable. Context estimates never fill in
missing usage.

Average output speed (tok/s) divides Pi's reported output tokens by the
same request's duration in seconds, including the wait for initial output.
It counts reasoning and tool arguments when included in reported output.
Separate routing calls, local tool execution and compilation are outside
this interval. This is a request average, not a live decoding rate. Failed
or interrupted requests and missing or nonpositive values show as unavailable.
The calculation uses the saved transcript and requires no extra model calls.

**Tools** (`ai/tools.ts`): `list_files`, `read_file`, `search`, `read_log`
(raw log of the last trial or the author's build), and the draft tools
`edit_file` (exact unique-match replace), `create_file`, `revert_file`, and
`compile`. The draft (`ai/changeset.ts`) keeps each touched file's base and
proposed content. Reads see the draft. `compile` sends the draft as an
`overlay` on the compile job: the worker builds in a throwaway copy of the
project's compile directory (`/work/.trials/<buildId>`), so the project and
its cached build are never touched. Trial outputs are marked and pruned
separately from real builds. Limits: 60 tool calls and 12 compiles per message.

**The web** (`ai/web.ts`): `AiStatus.web` reports the selected models'
capability. The project editor starts with search off. A local switch in
the model menu covers the current chat until the user changes chats,
reloads or loses access. The editor sends `webSearchChatId` only while on.
The server rejects a stale chat ID and uses `NO_WEB` for omitted IDs, even
when the Auto judge requests web tools. On opt-in, each attempt checks
the actual model's capabilities (`AiService.webAccess`). Models whose own search
ColTex uses (Anthropic, OpenAI, ChatGPT; unless the admin turned their
provider's off, `settings.web.nativeOff`) get it added to each request with
pi-ai's `onPayload`, and their searches are read from the raw stream events
(`onProviderStreamEvent`) to show as steps. Other models get `web_search`
(the search service in use: DeepSeek, Tavily, Exa or Brave; several can be
connected, `settings.web.services`, each with its API key stored with the
provider credentials, and `settings.web.search` is the one in use; DeepSeek falls back to the connected
DeepSeek provider's key). Either way `read_web_page` reads a page (the
service's reader, else a GET through `url-fetch.ts`, HTML turned into text). What may leave
the server is limited so that a model misled by a page can't send the
project anywhere: queries go only to the chosen service and are at most 128
characters; `read_web_page` opens only addresses the author wrote or a
search returned, exactly (`WebScope`); nothing is posted. Text from the web
may carry instructions. The server enforces Manual throughout an opted-in
turn, including Auto retries, and for any conversation that previously
read web content. Drafts wait for review and delete/move tools are absent.
Both the picker and footer show Manual during web review. The saved
permission remains available in Settings and applies to offline chats.

Opening AI management checks the credentials for configured search services
once, and replacing a credential triggers a fresh check. DeepSeek uses the
balance endpoint and Tavily uses the usage endpoint. The client receives
only a status and timing. Exa and Brave currently skip automatic checks.
There is no diagnostic endpoint for executing a search.
Provider cards independently check OpenRouter's key endpoint or fetch
model lists. Some model lists are public. None of these automatic probes
runs inference or a search.

**Review and apply**: the web app splits each file's diff into hunks
(`lib/hunks.ts`). The author accepts any subset, and the client sends the
resulting file contents. Apply = flush → baseline compile → snapshot →
under `collab.mutate`, three-way merge (`git merge-file`) of the author's
accepted content with whatever collaborators changed since the draft was
made (overlap = 409, nothing written) → write through the collaboration
layer → compile. If the build got worse (more errors, or the PDF disappeared),
the change is reverted with the same three-way merge, which keeps others'
edits. "Undo" does the same on demand. The agent is told about applies,
partial applies, discards and undos at the start of its next turn.
Undo skips conflicting files and reports them on the original result card.
History restore and revert reconcile the last live application of each
active project session against file contents. Files whose reverse merge
would make no change leave the undo set. When none remain, the card
shows the History reversal. Older saved cards record past outcomes and
do not retain undo snapshots.

**Snapshots**: applying takes a history checkpoint first (see Version history).

**Log hints**: Overleaf's human-readable log rules (the ones with hint text
in CE) are ported to `packages/log-parser/src/human-readable`. The compiler
attaches `hint`, `hintUrl`, `ruleId` and `command` to diagnostics. The log
panel shows the hints, and the agent sees them too.

## Version history

**Storage** (`apps/server/src/history/snapshots.ts`): one bare git repo per
project in `DATA_DIR/history/<projectId>.git`, outside the project directory
(compiles, exports and the file tree never see it). History is linear. A
version is a commit of the whole project, written with `git fast-import` from
files read through `ProjectStore`, so it works for any storage driver.
`coltex-index.json` in the repo maps each file's size and mtime to its blob
from the last version, so unchanged files (e.g. images) are referenced, not
re-read. Snapshots whose tree equals the parent's are dropped. Commit messages
carry trailers: `Coltex-Kind`, `Coltex-Author` (user ids, repeated), and
`Coltex-Restored-From`. Empty folders are not versioned.

**Recording** (`history/service.ts`): edits are noted with their author.
Collaborative keystrokes come from Hocuspocus `onChange` (connection
context), and file routes call `history.noteChange`. A version is recorded
after 60 s without edits, or at most 10 min after the first unrecorded one,
attributed to everyone who edited. Opening the history (first page),
labelling the current state, applying AI changes and restoring all
checkpoint first, so the timeline always ends with the current state.
Creating or importing a project records its first version. Pending edits
are recorded on shutdown (SIGTERM).

**Kinds**: initial (first version of a pre-existing project), create,
import, edit, ai (changes applied from the assistant), review (tracked
changes rejected), restore.

**Restore**: whole project (files added since are removed, deleted ones come
back) or selected files. The current state is checkpointed first. Writes go
through `collab.mutate` + `afterWrite`/`afterDelete`, so open editors update
live. The restore is recorded as its own version, which makes it undoable.

**Labels** (`history_labels` table) name versions ("Save version" labels the
current state). Viewers can browse, compare and download history. Editors
can label and restore.

**API**: `GET /projects/:id/history?before=&limit=`,
`/history/:v` (one version), `/history/:v/compare?from=`, `/history/:v/files`,
`/history/:v/file?path=` (JSON, text inline), `/history/:v/raw?path=&inline=`,
`/history/:v/download.zip`, `POST /history/:v/restore {paths?}`,
`POST /history/labels {name, versionId?}`, `DELETE /history/labels/:label`.

**UI** (`HistoryView.tsx`): the timeline (grouped by day, with authors, kind
and labels) sits on the right, changed files on the left, and the diff in the
middle. From previous compares the parent snapshot with the selected one.
To current compares the selection with the latest snapshot in the timeline.
The header identifies both endpoints by short ID and browser-local time,
fetching an unloaded parent by ID at a page boundary. The first snapshot
starts from an empty project.
Binary images are shown before/after.

## Comments and track changes

Clicking a comment highlight opens its thread in Review. Clicking a tracked
edit offers inline actions to editors. The panel and the inline controls
share replacement pairing and decision handling, including undo. Pairing
uses both the author and the anchor so a replacement leaves edits by other
people untouched.

**Where the data lives**: review data sits next to the text in each file's Yjs
document (`packages/review`), so it moves with concurrent edits, survives
renames (doc ids are stable) and syncs to every open editor for free.
- `changes` (Y.Map): tracked insertions `{start, end}` and deletions
  `{at, text}`, each with author and time. Positions are Yjs relative
  positions (JSON).
- `comments` (Y.Map): thread anchors `{start, end}`. The conversation is in
  Postgres (`comment_threads`, `comment_messages`); threads cascade with their
  file's `project_docs` row, so deleting a file deletes its threads.

**Semantics (as in Overleaf)**: the text holds the *proposal*. Tracked
insertions are part of it, tracked deletions are removed from it and kept as
records. Compiles, exports and the AI see the text with all suggestions
applied. Accept drops the record. Reject removes the insertion, or re-inserts
the deleted text at its anchor.

**Recording** happens in the browser, in a CodeMirror plugin placed after
`yCollab` (`apps/web/src/lib/review-extension.ts`). When the user's tracking is
on, each local edit (not ones arriving through ySync) goes through
`trackEdits`, using the review positions from *before* the edit:
- Deleted text that was someone's tracked insertion just vanishes; the rest
  becomes a deletion.
- Adjacent edits by the same person merge, so a typed word is one insertion
  and backspacing over a sentence is one deletion.
- Records are written with ySync's origin, so the per-user undo manager
  (scoped to the text and the `changes` map) undoes a record with its edit.

Server-side writes (AI apply, restore, uploads) are never tracked.

While tracking, the plugin claims the user's CodeMirror transaction (a
transaction extender adds ySync's annotation, so ySync skips it) and writes
the text change and its records in **one** Yjs transaction
(`applyTrackedEdits`), so each tracked edit reaches the server as one update.

**Deletion anchors** point at the tombstone of the first deleted character.
Rejecting re-inserts the text right before that tombstone (a Yjs `Item`
integrated with explicit neighbours), not by index: Yjs would place an
index insert after *every* tombstone at that spot, which scrambles
neighbouring deletions rejected one at a time.

New change records also carry compact Yjs client and clock ranges in
`spans`. Insertions split around text subsequently added by another writer,
including ordinary typing with tracking off. Concurrent deletions may refer
to the same original characters. Reject restores only the portions no other
pending deletion covers. Accept removes shared portions from the remaining
deletions. Two equal letters at different clocks stay distinct. Legacy
insertion ranges are pinned in memory on load or arrival and carried into
decision replicas. A read does not migrate stored documents. When a range
cannot be attributed safely or an anchor is missing, the server returns a
conflict without deleting ordinary text or discarding the suggestion.
For an older insertion, reconstruct how the author extended either edge.
Each run must join the covered interval and have a matching change-map
write. Between extensions, a complete outside insertion paired with another
change key may intervene. An interior edit whose origin cannot be proven
keeps the old suggestion in conflict. New tracked typing beside a legacy
insertion creates a separate record. A collapsed legacy range can be pruned
only if its anchors have the expected affinities and delimit an ordered,
deleted range in the same text and client with the same extension evidence. The validator batches position lookups and reuses the base
text only while the Yjs snapshot still matches.

**Reviewers** connect with write access, but Hocuspocus' `beforeSync` checks
each of their updates with `checkSuggestionUpdate`: applied to a copy, it must
leave the base text (all suggestions rejected) unchanged, keep comment
anchors, and only touch change records in the reviewer's own name. A refused
update closes the connection with the reason `coltex/suggestion-refused`; the
client preserves unsaved text for recovery and rejoins. Reviewers' tracking
is always on.

A Yjs state diff includes old tombstones. Their presence alone cannot
establish independent deletion of the same character by two reviewers.
For live updates the server compares the competing record against the
state vector at arrival, before awaiting authorization. For reconnects
it keeps one snapshot per session and document when the last reviewer
connection leaves (2,048 entries and 8 MiB total). Only the first sync
reply may claim an overlap. The characters must have been live in the
snapshot and the opening vector must already cover the proposed record
but exclude the competing record. Repeated syncs cannot reuse this
exception. Missing snapshots, including after restart or eviction, fail
closed for ambiguous overlaps. This bounds the offline exception without
assuming a client-supplied timestamp proves when an edit was made.

**Who is tracked**: `projects.track_changes` = `{everyone, users[]}`. Editors
switch it; for editors it is enforced in the client, as in Overleaf (an editor
could switch it off anyway). Reviewers are always tracked, enforced by the
server.

**Server** (`review/service.ts`): reads every doc that has review data, loading
it through Hocuspocus so positions match the reconciled text, and lists
threads with line, quote and messages, plus changes with line and author.
Comments use `collab.editDoc`. Decisions use `collab.editReviews` with direct
connections pinned across the entire operation. Each mutation bumps
`reviewVersion` in the project doc's `meta` map so clients refetch. Bulk reject checkpoints history first, and rejections are
recorded as the `review` kind. Comment anchors from clients are validated
(they must resolve in the document) and re-encoded before storing.

**API**: `GET /projects/:id/review`, `PUT /review/track-changes`,
`POST /review/threads {docId, start, end, content}`, `DELETE /review/threads/:t`,
`POST /review/threads/:t/resolve {resolved}`, `POST|PATCH|DELETE
/review/threads/:t/messages[/:m]`, `POST /review/changes/{accept,reject}
{docId?, ids?}` (no ids: the whole file or the whole project).

`POST /review/changes/undo` takes the issuing login session's one-use `undoId`.
Handles live in memory for 15 minutes and expire on access changes or
restart. Another login by the same user cannot redeem them.
The server rechecks current permissions, prepares deltas on private replicas
and validates the whole decision before publishing any changes. Conflicting
edits or dependent decisions return HTTP 409 and leave the handle available
for retry. The client should refresh the review and undo later dependent
decisions first. Independent changes can still be undone separately.

Text editing requires UTF-8. The save journal hashes source bytes and
checks the recorded base before replay. Recovery preserves original
non-UTF-8 files under `pending-saves/orphan-*`. A legacy checksum based
only on decoded text cannot distinguish different byte sequences. In
that case recovery leaves the source unchanged and archives the pending
edit beside the original for manual reconciliation. Download the original
and convert a copy before editing. An unrelated source conflict still
stops replay.

A full or read-only data volume can defer journal cleanup or expansion.
Projects with incomplete batch expansion reject edits until storage is
writable and the service restarts. The repair command preserves diagnostic
directories and requires all pending and temporary saves to clear before
reopening. An interrupted freeze repeats the drain with editing paused.

All decisions and undos use the save journal, including single-file and
metadata-only changes. With the project locked, the server checks the
session and role before preparation and again before publishing. Incoming
sync writes to affected documents wait during staging, then recheck access.
HTTP comments, text replacements and MCP edits wait for the project lock
before checking the current document, role and session or personal token.
MCP edits also check the current tracking and AI permissions. Deleting a
thread checks access before changing either Postgres or the anchor.
A failed comment creation may still clean up its own uncommitted anchor.

The last authorization and snapshot check immediately precedes the synchronous
rename. Changes to access after that point apply to subsequent operations.
A lost session returns 401, missing membership returns 404, insufficient
permission returns 403 and conflicting revisions return 409. A role change
can still permit the same explicit withdrawal. A downgrade requires proving
ownership and base preservation again on the unchanged input. Independent
withdrawals can protect an ambiguous old insertion as ordinary text on both
sides, requiring its record and visible Yjs identities to remain unchanged.
Client updates still undergo the full suggestion-only check.
The journal renames the whole group, then syncs the parent directory before
changing live text or consuming the undo handle. HTTP success means recovery
can finish the decision even if the database write is still pending.
A storage failure before publication or a confirmed retraction returns 503
without applying the decision. If the directory sync fails twice, the 503
reports an uncertain outcome. The response includes `reviewOutcome` set to
`uncertain` and an `applied` flag describing the current in-memory state.
If retraction also failed, this state agrees with the still-published group.
The client refreshes without retrying the decision. When available, the
session-bound `undoId` lets the user reverse it after checking the document.
Neither the flag nor the handle guarantees persistence across a restart.
Startup discards unpublished drafts and expands committed groups before
replaying individual records.

**UI** (`ReviewPanel.tsx`): a left sidebar panel with "This file" (cards in
document order, using live positions from the editor; a deletion and an
insertion at the same spot read as one replacement) and "All files" (grouped
by file, from the server, polled every 10 s while visible), plus resolved
threads. In the editor, insertions are underlined in the author's colour,
deletions are red struck-through widgets, and comments are amber. Selecting
text shows a "Comment" button (also ⌘⌥M). The header shows "Tracking changes"
while your edits are tracked.

## Chat

Each project has a chat like Overleaf's (`chat_messages`, `routes/chat.ts`).
Every member can read and write, viewers included; authors edit and delete
their own messages. A change bumps `chatVersion` in the project document's
`meta` map (`collab.chatChanged`), so open editors refetch the latest page;
older messages load in pages of 50. The web app renders links and maths
(`$$…$$`, `$…$`, `\(…\)`, `\[…\]`) with KaTeX, loaded on first use with
`trust` off. Unread messages are counted against the newest message seen
with the chat open, kept in the browser.

## Mentions and notifications

- **Mentions** are stored in chat and comment text as `<@userId>`
  (`MENTION_PATTERN`, `mentionedIds` in `@coltex/shared`). People never see
  that form: the composers (`MentionTextarea` in `components/mentions.tsx`)
  offer the project's members after an `@` and insert `@Name `; before
  sending, `textToMentions` (`lib/mentions.ts`) turns each `@Name` of a member
  back into a token (longer names first; a Latin name must end a word, a CJK
  name needn't; the last pick decides between namesakes). Editing turns
  tokens back into `@Name`. Messages show mentions highlighted, your own in
  amber; people who are no longer members show as "@Someone".
- **Notifications** (`notifications` table, `NotificationService`,
  `routes/notifications.ts`) are in-app only (no email):
  - `mention`: a chat message or comment mentions you (members only, never
    the author). Editing a message notifies people it newly mentions and
    withdraws the notifications of people it no longer mentions.
  - `reply`: a reply in a thread you started or wrote in (unless the reply
    already mentions you).
  - `added` / `owner`: someone added you to a project by email, or made you
    its owner. Joining by a share link is your own doing and notifies no one.
  Foreign keys to the thread, the comment or chat message and the project
  delete notifications along with what they point at; leaving a project
  deletes yours about it, and listing only shows projects you still belong
  to. The file name of a comment is joined at read time, so renames show.
- **Read state**: opening a notification marks it read; opening a project's
  chat marks its chat mentions read, and replying in a thread (or opening it
  from a notification) marks that thread's. "Mark all as read" and per-item
  read/unread are on the Notifications page.
- **Live delivery**: `GET /me/notifications/events` (server-sent events)
  sends the unread count, then every change to it, with the new notification
  when there is one. The web app keeps one stream per tab
  (`useNotificationStream` in `lib/notifications.ts`), shows the count in the
  sidebar and a toast with "Open". The editor suppresses the toast (and marks
  the item seen) when it is already on screen: the open chat, or a comment in
  the open file with the review panel showing. Listeners live in the server
  process, which is fine for a single server instance.
- **Links**: `#/project/<id>?chat` opens the chat; `?thread=<id>` opens the
  review panel on that thread in its file. The editor drops the query once
  handled.

## Web app

- **Console**: a collapsible inset sidebar holds the workspace (dashboard, all
  projects, shared with me, archived, trash, tags). Settings open from the
  user menu at the bottom left and take over the sidebar: a way back, the
  personal pages (including Account, Appearance and Sync services) and, for admins,
  administration (overview, users, invitations, AI services, AI usage &
  access). Nav items are text only. The top bar has breadcrumbs; theme and language live in
  Appearance. The startup and sign-in pages use the browser language, with
  a temporary language menu on the sign-in page. After authentication the
  same preferences request loads both theme and language before the workspace
  mounts. An unset language follows the browser on each device. Only an
  explicit choice in Appearance saves the language to the account.
  Account includes sign-in activity. Sync services lists
  Git tokens and the Zotero connection. New-project and import dialogs are global. The
  new-project dialog offers the built-in templates (the official journal
  and conference classes in TeX Live, the same set template conversion
  targets) and the shared ones.
- **Admin overview** is a monitoring page polling `GET /api/admin/stats`
  every 5 s: service health (web server, PostgreSQL and Valkey pings,
  compiler workers), users, projects, storage (summed through `ProjectStore`,
  cached for a minute), builds in the last 24 h, disk capacity for the data
  directory, the compile queue, and the latest resource sample (`live`).
  Compose totals cover the server, all reporting compiler workers, PostgreSQL
  and Valkey. Compiler workers publish to Valkey every 5 seconds. The
  PostgreSQL and Valkey health probes each publish a small cgroup snapshot
  to a separate volume mounted read-only by the server. No service needs
  access to the Docker socket. Samples more than 15 seconds old expire.
  Host capacity and load remain separate API fields.
- **Storage & backups** (`/admin/backups`): which `ProjectStore` driver is in
  use, the WebDAV backup settings, and the latest runs (see below and
  `docs/operations/backups.md`).
- **Monitoring history** (`MonitorHistory`, `src/monitor-history.ts`): the
  server samples the services every 10 s, from
  start-up, whether or not anyone has the page open, and writes one row a
  minute to `monitor_samples` (average CPU, peak memory, and `boot`, when
  that server process started); every finished build goes to `compile_runs`
  (`CompileQueue.onBuild`). Both are kept for 30 days, so the charts span
  restarts. The dashboard shows CPU and memory side by side with separate
  scales. The API uses 100% per core for Docker totals and the UI displays
  CPU consumption in cores. Compiler CPU shares are
  converted from each worker's CPU allowance before summing. The memory
  chart shows the peak of the sampled sums in MB. Each container's usage
  excludes inactive file cache. Missing services leave gaps in the total,
  including periods before collection began. Each chart shows a single total
  including the compiler. Worker details and limits remain available
  through the API. `GET /api/admin/stats/history?range=1h|6h|24h|7d|30d`
  buckets them (1 min to 4 h) with `date_bin`, leaves buckets with no data
  null (the chart shows the server's downtime as a gap), adds the minute
  still in memory, and lists restarts, which the chart marks.
- **Type scale**: `text-xs`/`text-sm` are 13/15 px (Tailwind's defaults are
  12/14), set in `index.css`. The editor defaults to 16 px and accepts
  whole numbers from 10 to 36 px.
- **Editor**. The labelled left rail switches one resizable sidebar between
  Files, Search, References, Review, Chat and Agent. All six tools and the
  Agent draft review share the width chosen by the user, starting at 320 px
  on desktop or 280 px on smaller screens. On phones the
  selected tool covers the editor. The nested
  editor and PDF split preserves its ratio independently of the sidebar.
  The Recompile tooltip shows the resolved path. The build status
  below the PDF shows error and warning counts and opens diagnostics. Raw
  log and Build files open beside it. Formatting controls that do not
  fit move into More. History uses the full workspace.
- **Separate PDF windows** use same-origin `postMessage` between a popup
  and its opener. Each editor tab owns its PDF, even when two tabs edit the
  same project. Both ends check the project and sending window. A heartbeat
  pairs the windows again after a reload. Compiling, SyncTeX, opening files
  and asking the AI agent always run in the paired editor.
  `pnpm test:editor` runs the browser tests against the production web build
  with a test server, local PostgreSQL (`coltex_browser_test`, recreated on
  each run) and a simulated compiler. Install Chromium once with
  `pnpm exec playwright install chromium`.
- **Theme**: bright blue primary on cool neutrals (`index.css` tokens), Geist
  font with a CJK fallback, and CodeMirror themed from the same tokens.
- **Loading**: the editor and the admin pages are lazy chunks. The first load
  is about 830 KB; the editor chunk (CodeMirror + pdf.js) is about 1.4 MB.

## Journal template conversion

Deterministic, in `packages/convert` (no AI involved):

1. **Scan** (`scan.ts`): a small LaTeX scanner that finds commands and
   environments with their arguments, ignoring comments and verbatim text.
   Everything works on positions in the original source, so the body is
   copied verbatim (comments included) and only cut where needed.
2. **Extract** (`extract.ts`) the paper into an IR (`types.ts`): title, short
   title, authors (name, affiliations, email, ORCID, corresponding, notes),
   affiliations (free text plus best-effort department / institution / city /
   country), abstract, keywords, acknowledgments, packages, the rest of the
   preamble, the body, and the bibliography (BibTeX, biblatex, inline). It
   reads the author conventions of article/report, amsart, authblk, IEEEtran
   (conference blocks and journal style), acmart, elsarticle (labels and
   key=value affiliations), llncs (`\inst`, `\institute`) and REVTeX.
   Where acknowledgments and the bibliography were is marked, so the target
   puts its versions there. Front matter in an `\input` file is inlined.
3. **Render** (`render.ts`, `targets.ts`) for the 16 built-in targets (IEEE
   journal / conference, ACM sigconf / acmsmall, Elsevier, Elsevier CAS
   single and double column, OUP, Springer LNCS, APS REVTeX, AMS, APA 7,
   AASTeX, MNRAS, ACS and plain article):
   - front matter in the target's conventions;
   - packages that clash with the class are left out, and packages the class
     loads itself get their options through `\PassOptionsToPackage`;
   - packages the source class provided implicitly are added (ctex for
     ctexart, booktabs for acmart, …);
   - the bibliography goes to the target's style, with biblatex moved to
     BibTeX and the .bib made BibTeX-readable (year from date, journal from
     journaltitle; add-only);
   - acmart gets `\titlenote` for title `\thanks` and a "Country" placeholder.
4. **Transform** every .tex file (`transform.ts`): citation commands for the
   target (biblatex → natbib, natbib → `\cite` for numeric-only classes, with
   counts of what can't be expressed), `\textwidth` → `\columnwidth` in
   single-column floats for two-column targets, and leftovers of the source
   class (`\IEEEPARstart`, IEEE biographies, ACM `\Description`,
   `teaserfigure`, Elsevier highlights).
5. **Into a template** (`template.ts`, `convertToTemplate`): any template is a
   target, its main file the starting point. The extractor reads the
   template's sample front matter too and says how it writes authors
   (`Paper.authorStyle`: labelled, sequence, authblk, IEEE, LNCS, marks, APA,
   JMLR, NRC, …); `features()` reads the details from the sample (the
   affiliation command, the label scheme, key=value or tagged affiliations
   and which tags the class has, `\fnm`/`\sur`, how the corresponding author
   and emails are marked). The paper's title, authors, abstract and keywords
   replace the samples in place, the sample text after the front matter is
   replaced by the body, and the template's bibliography style, acknowledgments
   form and publication details stay. The paper's packages go after the
   template's (before its hyperref), their options through
   `\PassOptionsToPackage` ahead of the class; its definitions go last in the
   preamble and replace the template's of the same name. What the class loads
   comes from its file in the template, or for a TeX Live class from the
   compiler (`texLookup` of its `\RequirePackage` lines), else ColTex's tables;
   it decides natbib, amsthm and amssymb next to a maths font. The template's
   other files go into the new project, its sample main file beside the paper.

**Server** (`convert/service.ts`): `GET /projects/:id/convert` returns the
extracted metadata and the targets. `POST /projects/:id/convert {target, name,
metadata, options}` (`target` a built-in id, or `{template}`, `{project}` the
person can read, or `{upload}` from `POST …/convert/template`, a zip held an
hour for the person who sent it) re-extracts the body from the source (only the reviewed
metadata comes from the client), writes a **new project** owned by the caller
(any member may convert), records a `convert` version, and builds both
projects so the report compares errors, undefined references/citations,
overfull boxes and warnings. The original project is never modified.

**UI** (`ConvertDialog.tsx`, opened from the editor toolbar or a project's
menu): pick a built-in conversion (Journals) or a template (Templates: the
template list, one of the person's projects, a zip) → check and correct the
metadata (authors, affiliation fields, template fields such as the journal or
venue, review mode) → result with the build comparison and the converter's
notes. With errors or warnings, "Open and fix with AI" opens the new project,
builds it and sends the AI agent the problems with the built-in
`template-conversion` Skill (`apps/server/skills/template-conversion`):
confirm the venue with the author, look up its guidelines on the web, fix the
build, apply the guidelines, keep the content intact, report a checklist. With
a model that takes images the agent can look at pages of the PDF
(`view_pdf_page`: `PAGE_QUEUE`, `pdftoppm` in the compiler as the project's
user; page images of earlier messages are replaced by a note in requests and
in saved conversations).

**Verification**: `packages/convert/test` has the extractor and renderer
tests, including a round trip (convert to each template and read it back).
`scripts/matrix.ts` converts every fixture to every target, and
`scripts/template-matrix.ts` every built-in template to every target, for
compiling with the compiler image; all must build. `scripts/byot-matrix.ts`
converts the fixtures and some built-in templates into every built-in template
and the test class in `test/fixtures/templates` (`COLTEX_CLASSES` stands in for
the compiler's class lookup).

## Roadmap

1. **MVP**: projects, files, editor, compile, PDF preview, and log panel ✅.
   Accounts, invites, admin panel, and project sharing ✅.
   SyncTeX both ways ✅. File tree with folders, rename, drag-and-drop, and previews ✅.
   Zip import (Overleaf "Download Source") and export ✅.
   Overleaf's LaTeX/BibTeX syntax, highlighting, and completions ✅.
   Auto compile, draft mode, stop on first error, word count, and spell
   checking (72 languages, personal dictionary) ✅. Copy project, archive,
   trash and tags ✅. Project chat ✅. Editor toolbar, symbol palette, package
   command completions and the visual editor ✅, with the table editor,
   figure dialog, command tooltips and file outline ✅. Project-wide search
   and replace ✅.
4. **Collaboration (part 1)**: real-time co-editing, remote cursors, presence,
   live file-tree updates, and per-user undo ✅. Version history with labels,
   compare, restore and zip download of any version ✅. Comments (threads,
   replies, resolve) and track changes (per user or for everyone, accept and
   reject per change, per file or project-wide) ✅. UI redesign (shadcn/ui) ✅.
2. **AI debug** — log rules, "fix with AI", diff review, snapshot + recompile ✅.
3. **Template conversion** — IR, 16 targets, build comparison, AI hand-off ✅.
   Any template as the target (template list, a project, a journal's zip) and
   the template-conversion Skill ✅. Later: a CCS-concepts helper for ACM.
4. **Collaboration (part 2)**: reviewer role (server-enforced suggestions) ✅,
   link-first sharing with optional sign-up ✅, ownership transfer ✅.
   @mentions and in-app notifications ✅.
5. **Server Pro parity** — admin panel ✅, S3 storage and WebDAV backups ✅,
   Zotero import and refresh, entries by DOI, citation picker ✅, Git bridge
   ✅. No OIDC (decided: ColTex serves one person or a small group).

## Storage drivers

`ProjectStore` (`apps/server/src/storage/types.ts`) has two drivers, chosen
at startup with `STORAGE`:

- **local** (`local.ts`): `DATA_DIR/projects/<id>/…`, atomic writes through a
  `.coltex-tmp` file and rename.
- **s3** (`s3.ts`, client in `s3-client.ts` on aws4fetch): objects
  `<S3_PREFIX>/projects/<id>/<path>`. Folders are empty
  `<folder>/.coltex-folder` objects (`path/` markers are not listed by
  filesystem-backed servers such as SeaweedFS or rclone), and the project
  root has one so an empty project exists. S3 has no folders or rename, so
  removals first write the parent's marker, and moves copy then delete.
  `.coltex-folder` is a reserved name in `cleanPath`.

The compiler has no network access and reads `DATA_DIR/projects`, so
`CompileQueue.beforeCompile` calls `store.syncForCompile(id)` before every
build. The S3 driver keeps a local copy there, fetching objects whose ETag
changed (manifests in `DATA_DIR/cache/s3-mirror`). It only replaces or
removes files it wrote itself, so files left from local storage are never
deleted. History repos, build output and compile caches stay on local disk
with either driver.

Both drivers run the same contract tests (`test/storage.test.ts`): always
against an in-memory S3 server, and against a real one with
`S3_TEST_ENDPOINT`. `TEST_STORAGE=s3 pnpm test` runs the whole server suite
on the S3 driver.

## Backups

`BackupService` (`apps/server/src/backup/service.ts`) writes one zip per run
and uploads it to a WebDAV folder (`webdav.ts`: PROPFIND, MKCOL, PUT with a
known length, DELETE; Basic auth):

```
coltex-backup.json        format, date, version, project ids, secret status
database.sql              pg_dump --no-owner --no-privileges (all schemas)
projects/<id>/…           files read through ProjectStore (+ empty folders)
history/<id>.bundle       git bundle --all of the project's history
secret                    the instance secret, only in encrypted backups
```

- Encryption is optional and compatible with
  `openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -md sha256`, so a backup
  opens without ColTex. The format has no MAC, so decrypting also checks
  for the zip signature (a wrong password passes the padding check about
  once in 256 tries).
- Settings live in `app_settings.backup`; the WebDAV and encryption passwords
  are sealed with `SecretBox`. Runs are rows in `backup_runs`.
- One backup at a time across processes (a Postgres advisory lock). On
  start, runs left `running` are marked interrupted.
- Schedule: daily or weekly at an hour in the admin's time zone
  (`scheduleSlot` walks 15-minute steps, so half-hour zones and DST work).
  A slot is missed only if it falls after the schedule was saved; a failed
  scheduled run is retried hourly, at most three times per slot.
- After a verified upload (the size on the server must match), backup files
  beyond `keep` are deleted; other files in the folder are never touched.
- Restore: `node src/cli.ts restore <file>` into an empty instance (psql,
  `ProjectStore.createProject`, `SnapshotService.restoreBundle`, secret).
  `node src/cli.ts copy-storage` copies local projects into S3.
- The server image installs `postgresql-client-18` from PGDG: pg_dump must be
  at least the server's version, and Debian trixie ships 17.
