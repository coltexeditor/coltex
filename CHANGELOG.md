# Changelog

All notable changes to ColTex. Versions follow `vMAJOR.MINOR.PATCH`; while ColTex is at 0.0.x, any release may change things.

## v0.0.7

### Added

#### Editor and navigation

- Open several files in tabs. Drag tabs to reorder them, close a tab with its close button or the middle mouse button, and return to the most recently used open file when closing the active tab. Each file keeps its cursor and scroll position.
- Use Quick Open with `Ctrl+P` (`Cmd+P` on macOS). Pick a recent file, filter by path, enter `chapter.tex:42` to jump to line 42 in another file, or enter `:42` to jump within the current file.
- Open the command palette with `Ctrl+K` (`Cmd+K` on macOS) or type `>` in Quick Open. Search by localized command name and run commands from the keyboard.
- Resize the sidebar independently of the source and PDF panes. Drag the divider between the file tree and document outline, or collapse, restore or reset the outline.
- Enter a whole-number editor font size from 10 to 36 px or adjust it one step at a time. The default is 16 px.
- Use the Agent-only layout for longer conversations. Open a diff when a draft needs review and return to the previous workspace layout when resuming work in the editor.

#### Main documents and builds

- Choose automatic main document detection or a fixed entry file in project settings. Automatic mode is enabled by default for new and existing projects.
- In automatic mode, a valid `% !TeX root` directive takes precedence. Otherwise, ColTex checks whether the active file can compile on its own and looks for entry files that include it. When several candidates include the same chapter, the project default takes priority, followed by `main.tex`, directory depth and path order.
- Resolve the build target and engine for each editor window. Two windows can compile the manuscript and a separate response letter without changing the shared main document. Pinning an entry file applies to the entire project.
- Reevaluate the target after edits to root directives, new files, changes from collaborators and rapid file switches. Report when no suitable entry file can be found.

#### PDF viewer and build output

- Zoom in and out, choose a preset percentage, fit the page or fit its width. Scroll horizontally and vertically at high magnification. These controls work in both the embedded and detached viewers. [#2](https://github.com/coltexeditor/coltex/issues/2)
- Enter a page number and press Enter to jump. Search the PDF and move between matches with Enter and Shift+Enter.
- Switch to facing pages in the zoom menu. Each viewer keeps its reading layout across builds.
- Jump from the source cursor to the PDF with `Ctrl+Alt+J` (`Cmd+Option+J` on macOS). Double-click in a detached PDF to return to the corresponding source location in its editor.
- Recompile, check build status, download the PDF and inspect diagnostics from the detached window. Open errors, warnings, typesetting issues and the log below either preview.
- Search the log by message, command or location such as `chapter.tex:42`. Enter and Shift+Enter step through matches with navigable locations. Open a diagnostic for a generated file at the corresponding read-only line of that build.
- Inspect auxiliary files such as `output.aux` and `output.bbl` in the build files panel. Download one file or a ZIP of the available outputs from the current build. The project source ZIP remains separate. [#1](https://github.com/coltexeditor/coltex/issues/1)
- Preview the first 2 MiB of a large output file, load more or load the entire file. Find searches the loaded text. Copy All retrieves the complete file first.
- For journal submissions, the viewer explains when to replace `\bibliography{…}` in a submission copy with the generated `thebibliography` environment. It distinguishes this BibTeX workflow from Biber/biblatex output that cannot be pasted in the same way.

#### Linked files, references and settings

- Check linked sources in batches while an editor with write access has the project visible. Files linked from another project use source versions. Linked PDFs follow successful builds of the source project's main document, excluding draft previews and temporary build targets.
- Hover over the link icon to see the source and whether the copy is current, needs a refresh, has local changes or cannot be checked. Local changes pause automatic replacement. A manual overwrite requires confirmation and another check before the write.
- Search references by DOI or filename, filter duplicate citation keys and duplicate DOIs separately, and jump from a filename and line number to the BibTeX entry.
- Search settings by page or individual option, including password and language. Press `/` in the settings sidebar, then use the arrow keys and Enter. Results respect the current account's permissions.
- Upload, replace or remove a profile photo in account settings. PNG, JPEG and WebP images up to 10 MB are supported. The avatar color remains configurable and identifies the user's collaboration cursor.
- Search the built-in guide locally in all 14 interface languages. Use `Ctrl+K` or `Cmd+K` in the guide, jump to a section and copy examples. The guide shows relevant sections for the user's role.

#### Agent conversations and draft review

- Choose **Ask Agent** on a source or PDF selection. Combine up to 32 excerpts totaling 50,000 characters in one request. Preview them in order and remove individual excerpts. PDF quotes include their page ranges.
- Quote part of an earlier reply in a follow-up. Revisit quotes in conversation history and open source references such as `main.tex:12` from an answer.
- Include the active file path and cursor line when available. Ask about a specific diagnostic from the build log or add the current diagnostics from the error count.
- Search conversations by title. Hover over a turn marker to preview the question and select it to jump back. Copy an individual code block or the complete final answer once streaming finishes.
- Switch between the latest edit and all pending changes. Navigate between hunks and jump to the original line. In source mode, reject or reselect an individual change inline while its original text still matches.
- Select the edits to keep in the full draft. Applying the selection discards unchecked edits. The pre-apply history snapshot and trial build remain part of the workflow.
- Inspect current context usage and capacity, cumulative conversation tokens, the last request's output rate and cache hits. The rate includes waiting time. Missing measurements stay blank. On small screens, tap the context indicator for details.
- Use turn navigation, reply quotes, copying and usage details in AI conversations for creating and editing Skills.

#### Models, providers and external tools

- Set reasoning effort independently for a manually selected model and for Auto's judge, light and strong roles, including roles that share a model. Defaults follow the reasoning levels supported by each model.
- See which model actually answered a completed turn. Models behind gateways show their publisher, and provider icons adapt to all six themes.
- Configure self-hosted endpoints using presets for Ollama, LM Studio, vLLM, llama.cpp and mlx-lm, or enter a custom endpoint. Choose the API protocol and model IDs, and supply an API key where required.
- Configure thinking through automatic detection, `reasoning_effort`, `chat_template_kwargs`, provider-specific fields or custom JSON. Set the default thinking effort for each model independently. Leaving it at Default lets the local service decide.
- Validate custom thinking fields before saving. Changing the endpoint URL clears the previously saved API key.
- Sign in to OpenRouter by pasting a one-time code when the browser and server run on different machines.
- Run read-only provider checks and inspect connection latency without running inference. Model discovery, successful verification, timeouts and unavailability have distinct states.
- Select an external tool in Agent settings to copy its MCP configuration, server address and token. Clients must support HTTP authorization headers. OAuth-only connectors cannot use this configuration.

#### Independent Pi runtime management

- The server image includes only Pi 1.2.0, the same version as ColTex v0.0.6. It works offline without a verification key. System administrators can download Pi 1.11.0 or 1.12.0 on demand from the signed release channel.
- Use **Manage versions** to search and switch to any release in the signed list, including older versions. ColTex rechecks the saved list’s signature on restart. Switching versions preserves saved Agent conversations. If a model is no longer available, select another model to continue the conversation.
- Preview changes to the provider and model catalog before switching. ColTex retrieves the public model IDs separately from the runtime archive. The comparison excludes custom endpoints and makes no requests to model providers.
- Download a runtime package on demand after confirming the switch. Follow the download in the same dialog or close it and reopen it with **View progress**. ColTex verifies the signature, platform, runtime API, archive length and SHA-256 digest before starting the candidate.
- Run downloaded versions in separate Node.js processes. Each candidate must pass a compatibility probe and a simulated model request before activation. A runtime missing a configured Auto routing model cannot replace the running engine.
- Runtime changes apply across the instance. Requests already in progress finish on their original runtime. Failed downloads, verification failures and unsuccessful probes leave the current engine in place.
- Preserve the selected Pi version across restarts and ColTex upgrades. Keep the signed version list and only the active external package. Remove the old package after a successful switch.
- Return to the bundled Pi 1.2.0 offline. Switching back to another release downloads it again. The server verifies the active archive on restart. If a saved runtime cannot be restored or its worker exits unexpectedly, ColTex falls back to the bundled runtime and pauses automatic updates.
- Opening the settings page reads local state only. **Check for updates** refreshes the signed version list and checks the upstream version without installing anything. Automatic updates are off by default. When enabled, ColTex checks every 12 hours and installs only newer compatible releases. Choosing an older release or returning manually to the bundled version disables automatic updates.
- Runtime updates require a trusted public key and access to the release registry. The administration page cannot change the trusted key, registry or package URL.

See [Managing the AI agent runtime](https://github.com/coltexeditor/coltex/blob/v0.0.7/docs/operations/pi-runtime.md) for runtime selection, automatic updates and recovery.

#### Save recovery and administration

- On browsers with IndexedDB, ColTex keeps a best-effort plain-text copy of unconfirmed edits. After reconnecting and signing in, open the matching project and document to download or discard the copy. Recovery never submits the text automatically.
- Copies are scoped to the site, account, project and document. A matching save receipt clears the current copy. Explicit sign-out clears that account's copies. Copies older than 24 hours are excluded and removed at the next lookup.
- Local copies are unencrypted and omit comments, revision attribution and history. Browser storage can be unavailable, and a sudden shutdown can interrupt the local write. Save any needed copy before signing out on a shared computer.
- View combined CPU usage in cores and memory usage for the server, compiler, PostgreSQL and Valkey. Hover for the breakdown. The total waits for all four services. The overview uses the browser's time zone and records samples every 10 seconds for 30 days.
- Change the published host port with `coltex set-port <PORT>`.
- Diagnose services with `coltex repair --dry-run`. It checks credentials with a temporary database client, leaves service state and data unchanged and returns a nonzero status when it finds a fault. Interactive repair can target an individual service.
- Recover an interrupted protected upgrade with `coltex recover`. Eligible root installations using systemd and local Docker also arrange temporary recovery on boot. See [Upgrade and recovery notes](#upgrade-and-recovery-notes) below.

### Improved

#### Startup, projects and settings

- Startup, first-time setup, sign-in and invitations share the same appearance controls. Changing the appearance preserves form input. Slow session checks continue loading, failed checks offer a retry and signed-out users reach the sign-in page.
- Serve precompressed versions of fingerprinted web assets, including selected JavaScript modules and WebAssembly. The application shell and API retain separate caching rules. Member lists use versioned photo requests.
- Press `/` on the projects page to search names, owners and tags. Combine terms with spaces. List and card views share sorting by name, owner or last edit, remember the sort order and offer a right-click menu.
- Press Down from search to enter the results. Navigate with the arrow keys, open with Enter, select with Space, rename with F2 where permitted and clear selection with Escape. Shift-click checkboxes to select a range. Filtering drops hidden projects from the selection.
- Project creation, template selection and ZIP import keep primary actions within reach on narrow screens. Empty lists, no matches and failed loads now have distinct messages.
- Group creation leads into inviting people by name or email. Sharing groups and AI access groups appear separately. Escape dismisses the people picker before closing the sharing dialog.
- Group related user, invitation, AI service and usage settings together. Git token counts exclude expired and MCP-only tokens. Zotero shows the connected account.

#### Writing, searching and compiling

- The editor header shows the project name and save state together. Files, Search, References, Review, project chat and Agent share the left toolbar. Editor-only, split and PDF-only layouts persist in the browser.
- Preserve panel widths when switching tools or returning from a narrow window. Keep the active section, breadcrumbs and outline in sync during pastes, line breaks, undo and redo. Defer work for a collapsed outline.
- Visual editing updates affected headings, preambles, equations and tables as the cursor moves. Leaving table editing refreshes the rendered table. Math previews reuse parsed macros.
- Run project search in a reusable worker, cache source text by version and ignore superseded requests. Recheck results after edits, moves, deletions and external updates.
- Batch LaTeX and bibliography metadata reads and reuse open documents for completion. Limit the amount of work needed to display Quick Open results in projects with many files.
- Search and word count identify skipped non-UTF-8 files while keeping valid files available. Agent and MCP searches also handle decoding failures without treating replacement characters as source text.
- Show whether a build succeeded, produced warnings or failed independently of save confirmation. Mark the preview stale when edits arrive during a build. Avoid invalidating it on identical content and skip redundant build and preview requests.
- Limit waits for compiler queue readiness, detect stalled builds sooner and bound retention of completed jobs. Give concurrent Biber runs separate PAR lock directories and report startup failures alongside TeX diagnostics.
- The references panel distinguishes an empty library from no matches or a failed read, shows result counts and offers a retry. Template conversion flags missing titles and authors during extraction and recognizes later corrections.

#### Collaborative editing and review

- Keep resolved discussions in a separate scrolling section at the bottom of Review. Reopen a thread, reply or edit in place, and select a quoted passage to return to the source. Previous and next controls step through comments and changes.
- Distinguish an empty file review from an empty project review. Reuse comment cards as anchors move, defer offscreen layout and batch checks for review data.
- Reduce repeated traversal of collaborative document history during ordinary typing and suggestion validation. Batch position calculations when separating or restoring edits from different authors.
- Reuse short-lived, isolated document replicas for consecutive review operations when their state can be verified against the current document. Rebuild the replica when equivalence cannot be established.
- Reduce the amount of historical deletion data carried by review decisions while preserving authorship, comment anchors and compatibility with older suggestions.
- Avoid rebuilding the entire review interface when the cursor moves or a collaborator edits another part of the document. Keep large review lists and individual decisions synchronized with the latest revisions.
- Project chat has clearer date separators, message actions and wrapping for long messages.

#### History and Git

- Compare the previous version with a selected version or the selected version with the current project. Both endpoints show timestamps, even across history pages. The first version can be compared with an empty project.
- Step through individual differences. Rename-only changes, unchanged text and versions identical to the current project have separate explanations.
- Stream history imports, reuse unchanged Git objects and directory trees, and publish a snapshot only after it completes. Failed imports leave the previous snapshot accessible.
- Resolve review anchors together with the corresponding document text when capturing history.
- When a Git push has committed but a follow-up sync fails, report a warning and reconcile on later Git access. A failure during the write itself still triggers rollback.

#### Agent and administration

- Show the effective permission first in the Agent footer. Distinguish reading, editing, responding and summarizing. Keep two-column tables within the sidebar and allow horizontal scrolling for wider tables.
- Keep an active answer streaming when switching tools or closing the panel. Reuse the stream on return and batch updates to reduce editor redraws. Ending a session stops its requests and streams.
- Check image support, tool support and available context before routing an Auto request. Recheck access before switching to the strong model. An eligible failure can trigger one alternate attempt before any output or tool use. Manual selections, billing failures and partially completed work are excluded.
- Separate search service connection checks from actual searches. Saving a key or successfully contacting a provider does not verify a search result.
- Show invitation and backup settings in two columns where space permits. Expand WebDAV details on demand and show the next scheduled backup and password guidance.
- Capture a consistent database and project copy while writes are paused. Release the locks before compression, encryption and upload. Stream large archives and limit concurrent reads for local and S3 storage.
- Share storage scans across concurrent administration requests, bound the work and retain the last successful totals when a scan fails. Share container sampling across resource views.

#### Documentation

- Reorganized the READMEs in all 14 supported languages and moved detailed guides and reference material under `docs/`.
- Provide localized guides for writing and reviewing papers, managing teams, sharing projects and maintaining an installation.
- Provide self-hosting documentation in all 14 languages, covering upgrades, networking, storage, backups, recovery, Git integration and Pi runtime management. Developer documentation remains in English.
- Expand the getting-started instructions for moving projects from Overleaf, including source ZIP imports, relevant `.bbl` and `latexmkrc` files and the first build.
- Expand the built-in help with guidance on save recovery, access permissions, auxiliary build files, self-hosted AI endpoints and maintenance.
- Check translated documentation for missing sections, outdated source revisions, broken links, localized interface labels and changes to commands or configuration examples.

### Fixed

#### Editor, builds and imports

- Keep open tab paths in sync after file and directory moves. Restore interaction after closing a dialog, menu or mobile navigation panel even when its animation completion event is missing.
- Keep detached PDFs paired with the editor that opened them across reloads, closure and reopening. Navigating or rebuilding in one window no longer redirects another window on the same project.
- Preserve pinned and wrapper TeX entry files through ZIP import, initial opening, editing an included manuscript and reloading. Exclude ordinary chapter fragments from standalone build candidates.
- Merge duplicate diagnostics at the same location while retaining equivalent errors in different chapters. A missing source excerpt no longer consumes the next diagnostic. Resolve auxiliary-file links against the matching build.
- Check bibliography snapshot contents during incremental builds. Isolate compiler caches, roll back newly mirrored sources on failed sync and quarantine mirrors with uncertain ownership. Process cleanup avoids interrupting SyncTeX and PDF reads.
- When a second ZIP is selected, ignore stale results from the first. Reject file and directory path collisions during import and clean up partial imports on failure.
- Report malformed DOI encoding. Fill a missing article journal only from suitable metadata, preserve existing fields and avoid treating proceedings titles as journal names. Flag incomplete references for review.
- Require a narrower search before Replace All when results are incomplete or span more than 1,000 files. Revalidate original text and match conditions, including whole-word boundaries, and skip changed or missing matches.

#### Saving, collaboration and permissions

- Keep the current tab active when saving is blocked. Further typing cancels a pending file switch so a later retry cannot unexpectedly move the writer elsewhere.
- Handle reconnects, simultaneous first opens, renamed files and deleted paths more carefully. Prevent stale clients from reinserting whole documents or bringing deleted files back. Retry pending writes when storage recovers.
- Freeze source downloads against a single project state. Builds and history snapshots account for recent collaborative text. Skip unchanged collaboration flushes.
- Recheck access to the source project when adding or refreshing a linked file. A failed check leaves the status unknown instead of marking the file current. Detect changes made between confirmation and overwrite.
- Recompute live access after role changes, member removal, group deletion, account suspension and session expiry. Check the initiating session again for queued writes, streaming operations and review decisions. Preserve unconfirmed text for recovery where possible.
- An administrator password reset revokes the affected user's sessions and Git and MCP tokens together. Other accounts keep their sessions and tokens.

#### Suggestions and revision history

- Preserve character order and authorship around nested suggestions, hidden deletions and identical text at different positions. Rejecting a change restores the corresponding characters without duplicating ordinary text or assigning it to a different reviewer.
- Preserve independent overlapping deletion suggestions when disconnection records establish concurrent edits. A session that already observed a deletion cannot claim it again by opening another tab or reloading. A reviewer can reject or undo one author's deletion separately.
- Where older suggestions lack reliable attribution, preserve the original text and report a conflict. Opening a document, losing permissions or deciding a neighboring suggestion must not turn ordinary text into another person's reversible edit.
- Journal review revisions and stage decisions across files before confirming success. Check for conflicts before multi-file undo.
- Ignore stale review lists and retain the full text of long suggestions. Preserve unaffected edits when accepting, rejecting or undoing changes across multiple documents.

#### Bulk edits and Agent drafts

- Handle swaps between files and nested directories in history restores, undo and Git pushes. Check unrelated descendants and empty directories before changing a path.
- On interrupted multi-file writes or access revocation, attempt to restore file contents, document identities and Git refs. Incomplete rollback diagnostics include the project, pre-change snapshot ID and failed recovery count.
- Stopping Auto during model selection interrupts the judge and avoids duplicate turns. Report missing source text when a proposed edit can no longer find its target.
- Agent undo preserves later nonconflicting edits, flags files it cannot revert and avoids recreating files deleted afterwards. Result cards reflect full or partial history restores while keeping unaffected files eligible for undo.

#### Backups and services

- Check nonempty restore destinations and Git bridge data before restoring. An interrupted restore leaves a `.restore-in-progress` marker that blocks service startup and upgrades until the restore is resolved.
- Ask for the Cloudflare token again if the stored value cannot be decrypted. Keep storage totals available during transient failures.
- Reconnect compatible editors after maintenance, including tabs opened during the pause. Block the upgrade when outstanding collaborative saves cannot be resolved.
- Detect recent Valkey startup failures even when the Docker log ends with an incomplete record. Provide a separate offline repair procedure for eligible append-only file corruption.

### Changed

#### Defaults and permissions

- Signed-in language preferences now follow the account across browsers. Public pages use guest language and appearance preferences after sign-out. The editor entry is labeled **Agent** in all interface languages.
- Automatic main document detection is enabled by default for both new and existing projects. Select a fixed entry file in project settings to keep the same build target across editor windows.
- Selecting text alone no longer attaches it to a prompt. Adding a quote deselects automatic diagnostics for that request. Use the error count to include them again.
- Web access starts off on entering a conversation and resets on switching conversations or reloading. Enabling it or continuing a conversation that already contains web content enforces manual review on the server, including after web access is turned off. File moves and deletions are restricted. Saved permission preferences remain intact. External MCP clients use their own authorization.
- **Saved** now requires a server persistence receipt matching the edit. A transport acknowledgment alone is insufficient. The editor distinguishes retries, a full disk and read-only storage and offers a text download when recovery is needed.

#### Configuration, schema and dependencies

- Production Compose requires nonempty `POSTGRES_PASSWORD` and `VALKEY_PASSWORD` values. The installer generates separate credentials for new installations.
- Valkey now defaults to `VALKEY_APPENDFSYNC=always` and keeps syncing during AOF rewrites. Choosing `everysec` reduces sync frequency at the cost of possible recent queue data loss after a power failure.
- Set `COMPILER_CPUS` to cap the compiler's CPU allocation. The default `0` adds no cap. Automatic scheduling considers available CPU and memory. Set `COMPILE_CONCURRENCY` for an explicit worker count.
- Upgraded the development toolchain to Node.js 26 and pnpm 12, queue dependencies to BullMQ 6 and ioredis 6 and bundled network tools to tailscaled 1.106.6 and cloudflared 2026.12.2.

| Migration | Schema change |
|---|---|
| `0042_profile_avatars` | Adds `avatar_id` and binary `avatar` data to `user_preferences`. |
| `0043_linked_file_versions` | Adds `synced_hash` and `source_version` to `linked_files`. |
| `0044_project_resources` | Adds `project_cpu`, `project_mem` and `compiler_core_pct` to `monitor_samples`. |
| `0045_automatic_main_document` | Adds `projects.auto_root` with a non-null default of `true`. |
| `0046_account_locale` | Adds `user_preferences.locale` for the account's interface language. |

#### Maintenance and distribution

- Run dependency and container image scans alongside Pi runtime update checks through Weekly Maintenance every Monday at 00:00 UTC. The jobs run independently and produce a combined summary. Individual workflows remain available for manual runs.
- Require matching stable releases of `@earendil-works/pi-agent-core` and `@earendil-works/pi-ai` to be at least 24 hours old before preparing a runtime update.
- Build and test runtime packages on native Linux amd64 and arm64 runners. Verify the extracted archives and run adapter compatibility tests before a separate signing job publishes them.
- Maintain a signed version index for each platform. The publication workflow checks Pi 1.11.0, Pi 1.12.0 and the latest eligible release. It builds missing packages once per version and platform and retains previously verified entries. Instance-level automatic updates remain independent of the weekly publishing schedule.
- Include license texts and attribution notices in the server and compiler images, web distribution and standalone Pi runtime archives. Web builds generate a third-party dependency notice. Pi packaging checks upstream license texts before signing.
- Expand release validation tools for concurrent editing, review decisions, interrupted writes, encrypted backup restoration, storage failures and recovery after an unexpected shutdown.

### Upgrade and recovery notes

#### Upgrading from v0.0.6

- Use the official `coltex update` command from the existing installation. Make an independent, restorable backup first. Keep the original checkout, `.git`, `.env`, Compose project identity, mounts, images and volumes. Preserve `DATA_DIR/pending-saves` even when project files are stored in S3.
- Keep the original services running before starting the update. The updated CLI checks credentials, migration history and service readiness, compiles a test document and waits for idle queues. Run `coltex check` after the upgrade to verify the installation. Run one deployment command at a time.
- For manual installations, record the **current** PostgreSQL role password in `POSTGRES_PASSWORD`. Changing the environment variable alone does not rotate the database password. Check for shell overrides. With bundled Valkey, the CLI generates a missing password after database authentication. Manual deployments must set the same `VALKEY_PASSWORD` for Valkey, server and compiler and recreate those services together.
- Allow at least **twice the current database size plus 256 MiB** of free space on the PostgreSQL filesystem **after image preparation**. This minimum applies when migrations are pending. Allow extra room for WAL and growth. The CLI checks space twice and stops if it cannot stage the copy.
- Schedule downtime and ask collaborators to save and pause before upgrading. Older v0.0.6 tabs may lack the new maintenance prompt. Compatible clients show a 30-second countdown. A separate 30-second window allows connected writers to confirm their saves and active requests and jobs to drain. Missing confirmations block the upgrade. Migration and service checks take additional time.
- With pending migrations, the CLI disables connections to the original database and migrates a temporary copy in the same PostgreSQL instance. It checks migration history, row counts and project storage before switching database names. Without migrations, the original database stays in place.
- The new server initially exposes health and maintenance status. Editing, WebSockets, scheduled backups and other background work wait for readiness checks. The CLI checks the live service again before removing the old database.

#### Backups and instance secrets

- Encrypted backups include the instance secret generated by ColTex. Unencrypted backups omit it. Preserve the original `DATA_DIR/.secret` separately when using unencrypted backups.
- If you supply `COLTEX_SECRET` yourself, neither type of archive includes that value. Provide the original secret during restoration and subsequent server startup. The default Compose configuration does not forward a custom `COLTEX_SECRET` from `.env`.
- Restoring with a different instance secret invalidates existing sessions and can require reconnecting AI services and resetting affected two-step verification credentials.
- The active Pi runtime archive, signed list and deployment state live in `DATA_DIR/cache/pi`, outside project backups. Preserve the cache separately if the restored installation must continue using a previously downloaded runtime without network access.

#### Interrupted operations and limitations

- **Upgrade.** Before the decision to reopen is recorded, recovery attempts to resume the original database and services. After that decision, recovery proceeds forward to protect new writes. The checked-out version alone cannot identify the active services. Protect `.git/coltex-upgrade` like `.env` because it can contain private configuration.
- **Reboot.** Automatic recovery requires a trusted root-owned checkout, systemd, the default local Docker context and settings available at boot. Non-root installations, remote Docker and custom Compose file lists may require `coltex recover`. Keep the recorded resources intact.
- **Service repair.** Missing server and compiler containers can be recreated from local images. Missing database or queue containers require inspection. Ordinary repair does not reset volumes, change permissions or rotate credentials.
- **Valkey AOF.** If `coltex check` reports corruption, pause traffic and follow the [offline repair procedure](https://github.com/coltexeditor/coltex/blob/v0.0.7/docs/operations/operations.md#valkey-startup-after-an-unclean-shutdown). Allow downtime and space for three queue copies plus one incremental segment. `coltex repair valkey` archives the original and tests a work copy offline. Only a checker-confirmed boundary followed by 1–4,096 zero bytes in the final incremental segment qualifies for a second confirmation and replacement.
- **Interrupted queue repair.** Resume with `coltex repair`. Keep the original resources and repair archive until documents, suggestion authors and pending builds are verified. Recent jobs and rate-limit counters may be lost even after successful repair.
- **Git rollback.** If both a bulk write and its rollback fail, Git refs and stored files can diverge. On `Bulk change rollback incomplete`, preserve the project and inspect the recorded snapshot before resuming Git access. A later sync could otherwise commit residual changes.
- **Concurrent review.** Missing snapshots, a restart or an ambiguous disconnect can cause a legitimate overlapping deletion to be rejected. Downloadable local copies recover text only.
- **Long editing histories.** Documents with extensive collaborative editing history can still take longer to save or review under sustained concurrent activity, particularly when backups run at the same time. Scheduling backups during quieter periods can reduce contention on smaller instances.

See the [operations guide](https://github.com/coltexeditor/coltex/blob/v0.0.7/docs/operations/operations.md#upgrading-an-existing-installation) for deployment checks and recovery procedures and [Backups and restoring](https://github.com/coltexeditor/coltex/blob/v0.0.7/docs/operations/backups.md) for backup contents and restoration requirements.

## v0.0.6

Export to Word, the AI agent on the web, 60 templates across twelve fields, groups, templates shared with groups, conversion into any template with an AI agent Skill to finish it for the venue, a compiler that keeps up when several people build at once and keeps each project's builds apart. ColTex also moves to the coltexeditor organization on GitHub.

### New

- **Export to Word**: a project's menu and the project settings have Export to Word…, which turns the paper into a .docx with pandoc. The title page comes from the document (title, authors, affiliations, corresponding author, abstract, keywords) for the journal classes the converter reads; maths become Word equations; figures, tables and equations are numbered; PDF and EPS figures become pictures (also those in `\graphicspath`'s folders; a figure that can't be converted is named in its place). Tables become Word tables, including those in `\resizebox`, `table*` or with siunitx columns. The reference list keeps its place and heading, and citations link to their entries. Citation styles: like the document, APA, Vancouver, AMA, IEEE, Nature, Chicago, or a .csl file in the project; a journal's Word template (.docx) in the project can give the styles (without one, headings are black).
- 60 built-in templates across twelve fields (general; computing and electrical engineering; engineering; physics; astronomy; chemistry; life sciences; medicine; mathematics and statistics; economics; social sciences and humanities; earth and environment), with separate templates where one class serves several kinds of venue (Elsevier, IEEE, ACM, REVTeX, APA 7, ACS). For medicine: clinical study (CONSORT), trial protocol (SPIRIT), observational study (STROBE), diagnostic accuracy (STARD), systematic review (PRISMA 2020), case report (CARE) and research letter, besides the Elsevier, OUP and Nature articles. Templates whose files may not be redistributed (NeurIPS, ICML, ICLR, ACL, CVPR, Springer Nature and others) are not built in: the help lists them, to download from the journal or conference and import.
- **Groups** (Settings → Groups): anyone makes a group and invites people on the server, who join by accepting. A project can be shared with a group: everyone in it gets the role, people who join later too, and people who leave lose it.
- Templates are shared by administrators: with their groups and people they pick, and by the system administrator with everyone. Anyone can import a journal's zip as a template of their own (sharing it is optional, and for administrators); importing makes no project in the workspace, the template keeps its files. Templates get a field. The new-project dialog shows them all in one list, filtered by field, each tagged Built-in, shared by the system administrator, shared across its groups, shared by someone, or Only you.
- **The AI agent on the web**: the AI agent searches the web and reads web pages. Anthropic, OpenAI and ChatGPT models use their own built-in search; other models use a search service an administrator connects in Settings → AI services (DeepSeek, Tavily, Exa or Brave Search; DeepSeek can use the connected DeepSeek provider's key; several can be connected, with one in use). Nothing of a project can leave this way: queries go only to the chosen search service and are short, and only addresses the author wrote or a search returned can be read. While the AI agent can use the web, its changes always wait for review whatever the permission, and it doesn't delete or move files.
- Conversion between templates: every built-in template converts to every target and builds (60 templates by 16 targets checked). It reads Springer Nature (sn-jnl), Oxford University Press, Elsevier CAS, BMC and the new templates' classes: authors with their names and degrees, affiliations, `\abstract{}` and structured abstracts, keywords, back matter; commands of packages the target drops (line spacing, line numbers and others) keep working. New targets: Elsevier CAS (one and two columns), OUP, AMS, APA 7, AASTeX, MNRAS and ACS. The target list is plainer.
- **Conversion into any template**: besides ColTex's own conversions, a paper converts into any template: one from the template list (the same list as for new projects; a built-in template uses ColTex's conversion for it), one of the person's projects, or a journal's zip uploaded in the dialog. The title, authors, affiliations, abstract and keywords are written where the template has its samples and the way it writes them (its label scheme and fields, Springer Nature's `\fnm`/`\sur`, Elsevier's `organization=`, and so on), the sample text is replaced by the paper, and the template's class and style files come along. Converting each test paper into every built-in template builds.
- **The template-conversion Skill**: a built-in Skill for the AI agent that finishes a conversion. After a conversion with errors or warnings, **Open and fix with AI** starts it: it asks which journal or conference the paper is for, looks up the venue's current author guidelines, makes the paper build, and brings it in line with the guidelines without changing its content.
- The AI agent can look at pages of the PDF (with models that see images) to check the layout that the log can't show.

### Improved

- New project: **Import template** is the first card of the template list, and a search field finds templates by name or description.
- Updates download only what changed: TeX Live stays the same for a year (TeX Live 2026 now; it moves with each year's release), and ColTex's own part is the compiler image's last layer, so an update is usually some tens of megabytes instead of several gigabytes. The update that brings a new TeX Live says so.
- The AI agent answers in the language of the interface (unless spoken to in another one).
- The log has no "Ask AI" button on each error any more: it had the AI agent fix the error, not explain it. **Fix with AI** at the top hands over the build's errors.
- The compiler runs as many builds at once as its CPUs and memory allow (two before), and fewer while memory is low. The administration overview shows how many.
- A project's builds wait their turn on the server, so one busy project no longer holds the compiler while other people's builds wait.
- The AI agent compiles less: not to look at what's wrong (it reads the latest build's log), not the same draft twice, and at most five times a message. Builds it no longer needs after Stop are taken out of the queue.
- The word count counts `\abstract{...}` as the abstract.
- Self-hosted endpoints no longer ask for a context window: the context and the length of answers are the server's settings (Ollama, vLLM, LM Studio), so ColTex sends no limit of its own, and the AI panel shows how many tokens the chat uses.
- The message boxes of the AI agent, the project chat and the skills chat grow with the text, and can be made taller by dragging their top edge.
- The repository is now github.com/coltexeditor/coltex and the images are at ghcr.io/coltexeditor. Old links keep working, and `coltex update` moves an install's image address and Git remote to the new ones by itself.
- The short install command is `curl -fsSL https://coltexeditor.github.io/install.sh | bash`.
- The vulnerability scan lists its findings by image and package, with the fixed version, and keeps the full report with the run.
- Fewer known vulnerabilities in the images: Tailscale 1.104.2 and cloudflared 2026.10.3, built with a current Go; the server image no longer carries npm, pnpm, yarn or an old esbuild, which it never ran; the compiler image leaves out tlcockpit, TeX Live's graphical package manager, which can't open in a container.
- Builds of different projects are kept apart: each runs as a user of its project's own and can't read other projects' files, which TeX (and a project's latexmkrc) could do before. Valkey, which builds could reach, has a password; `coltex update` adds one to existing installs.

### Fixed

- The list of sign-ins (Settings → Account, and Sign-ins for the system administrator) grew longer with every “Show more”. It now shows ten at a time, with the range, the total and buttons for the previous and next page under it.
- In Chinese, Japanese, Korean and Russian, the Failed tab of the sign-ins page and a failed backup were labelled as a failed build.
- An affiliation written partly outside its tags (an institution without `\orgname`, an address written in `\orgaddress` as plain text, as OUP's and Springer Nature's classes allow) kept only its tagged parts in Word export and conversion. The rest is now kept, in the order it was written.
- When the AI agent reached the limit of steps for one message, it stopped without a word. It now tells you what it did and what is left (and if it doesn't, a note says it stopped and that “continue” lets it go on).
- Links in the PDF preview did nothing. Citations and references to figures, tables, equations and sections now jump to their place, and web addresses open in a new tab.
- A process a build left running could keep the compiler waiting for that build forever.
- A build that failed with an error (for example a file deleted while it started) stopped the whole compiler, and every build running or waiting with it hung until it timed out.
- After installing, `coltex` wasn't found in new SSH sessions on systems whose login doesn't read `~/.bashrc`. The installer now adds `~/.local/bin` to the files a login reads too, and `coltex update` adds it to installs that had it only in `~/.bashrc`.
- `coltex update` right after a release, while the Alibaba Cloud mirror didn't have its images yet, tried to build them from the sources instead of taking them from GitHub. It now downloads them from GitHub, and the next update uses the mirror again.
- An update that stopped half way (the images not downloaded) said the new version was already installed when run again. Running it again now finishes it.
- With automatic or full access, Stop didn't stop the AI agent while it applied its changes and built the project after a reply.
- When the server restarted behind a proxy that answered with an error meanwhile (such as 502), the AI panel showed a reply in progress, and new notifications didn't arrive, until the page was reloaded. They now reconnect by themselves.

## v0.0.5

Two-step verification, a record of sign-ins and protection against password guessing, renaming projects, security headers, and `coltex update` with the installer's download bar.

### New

- Two-step verification, for whoever turns it on in Settings → Account: a code from an authenticator app after the password, 10 recovery codes, and "don't ask again on this device for 30 days". `coltex reset-2fa <email>` turns it off for someone who lost both.
- Sign-in activity in Settings → Account: each sign-in with the result, the browser and the address with its place (country, region, city and network operator, looked up in a database on the server; addresses are never sent anywhere). Places are shown in the interface language: countries and first-level regions everywhere, and places in China in full.
- Administration → Sign-ins, for the system administrator: everyone's sign-ins, locked accounts and blocked addresses, and each person's signed-in devices, which can be signed out one by one or all at once.
- Sign-in protection, without third-party services: from unfamiliar addresses, a small proof of work in the browser from the third failed attempt, a 15-minute wait after five, and the account locked for unfamiliar addresses after ten, until the system administrator unlocks it (they get a notification; `coltex unlock <email>` on the server). Addresses where the account signed in before only wait. An address on the internet that fails 20 times in an hour is blocked for a day.
- Rename a project from its menu in the project list, or by clicking its name at the top of the editor.

### Improved

- `coltex update` shows the same one-line download bar as the installer, with the speed, where the images come from and retries, and starting the services is one line too.
- `coltex update` hands the rest of the update to the version it just got, so later versions can do what they need on the way.
- ColTex's pages send security headers: no framing by other sites, only its own scripts (a Content Security Policy), no content sniffing, and no referrer to other sites. With `--domain`, Caddy adds HSTS.
- The API description (`/api/openapi.json`) needs a signed-in account.
- Dependencies updated to their patched releases.
- The README starts with a quick start.

### Fixed

- Signing in with an email that has no account and a short password answered differently from a wrong password, which told that the account didn't exist.
- The `--images` help said the installer picks Alibaba Cloud in mainland China; it uses whichever registry answers faster.

## v0.0.4

Projects from Overleaf and VS Code compile and import cleanly, a simpler installer, grouped `coltex` help, and skills that are all your own.

### Fixed

- A project whose `latexmkrc` sends the output to another folder (`$out_dir = 'build'`, as VS Code's LaTeX Workshop is often set up) no longer fails every build. ColTex keeps latexmk's output where it reads it; the rest of the `latexmkrc` still applies.
- With many files, the file tree no longer runs under the file outline in the editor's side panel.
- The installer's download bar looked full from the start in terminals that don't dim text (PuTTY, for one).

### Improved

- Importing a project leaves out the build files other editors leave behind (`.aux`, `.log`, `.synctex.gz` and the like) and folders such as `.vscode`, as Overleaf does. `latexmkrc` and `.bbl` files are kept.
- A PDF opened from the file tree is shown like the build's PDF, filling the pane, and images are shown on white instead of a checkerboard. A file that isn't a readable PDF says so instead of showing nothing.
- The installer asks only for the language and the TeX Live edition. Remote access (Tailscale, Cloudflare Tunnel) is turned on afterwards in Settings → Network, or with the same options as before. The edition choices say what each contains.
- The installer's download shows the speed instead of the time and says in one line where the images come from. The closing screen lists the common commands and, when `~/.local/bin` isn't in `PATH`, one line that adds it and works right away.
- `coltex help` groups the commands by task and says what each does; `coltex cli` on its own shows it too.
- Downloads of ColTex's code from GitHub, in the installer and in `coltex update`, are tried again when the connection is reset.
- Skills are each person's own, for all their projects. Project skills are removed.

### New

- `coltex reset-password <email>` and `coltex system-admin <email>`, without `coltex cli`.
- Installs and `coltex update` follow full releases (`vX.Y.Z`) only, so a pre-release is installed only when asked for with `--version`.

## v0.0.3

Fixes for the Cloudflare Tunnel, ports, the data folder and downloads, the images on Alibaba Cloud for mainland China, three new maintenance commands, and themes kept with your account.

### Fixed

- Cloudflare Tunnel: changing the tunnel (or the kind of link) while cloudflared waited to restart could leave two of them running, fighting over the metrics port (`address already in use`). There is now only ever one.
- Installs no longer publish PostgreSQL (5432) and Valkey (6379) on the host, so they don't clash with a database already running there.
- A data folder owned by root (Docker recreates it that way after it was deleted) made the server restart over and over (`EACCES … /data/.secret`). `coltex start`, `restart` and `update` now fix the owner first, and the server says which `chown` to run instead of printing a stack trace.
- `docker compose` commands run by hand no longer warn that `COLTEX_BIND` is not set.

### Improved

- The theme is kept with your account instead of the browser, so it follows you to other browsers, and the sign-in page always shows ColTex's default blue. Dark and Moss use dark grey instead of near-black. Sepia and Espresso are replaced by Lavender and Plum (violet). Project cards take the theme's colour.
- The skills chat (Settings → AI skills) has a floating message box with the model, thinking level and usage inside it.
- Skills are personal: the project settings no longer have an AI skills section, and skills the AI agent drafts are saved to your skills.
- Choose your avatar colour in Settings → Account (it is also your cursor's colour in the editor). The initials grow with the avatar.
- References → Add has a Search (or Add, for a DOI or arXiv id) button that shows when it is working.
- `coltex cli reset-password` leaves a trace: the account's owner gets a notification, and the server's log records it.
- The sign-in, setup and invitation pages link "Open source under AGPL-3.0" to the repository.
- Cloudflare Tunnel: when QUIC can't get through (a firewall, or a proxy that drops UDP), it switches to HTTP/2 by itself. A rate-limited temporary link (429) is asked for again less and less often instead of every 5 seconds. Common errors are explained in plain words, each line once, and changing the tunnel warns that its hostnames stay on the old one (Error 1033).
- The compiler images come in layers of about a gigabyte instead of one TeX Live layer of up to 7 GB, so a download that breaks only repeats the part it was on.
- Downloads cut off by the network are tried again (three times in all, keeping the finished layers), in the installer and in `coltex update`. When it still fails, it says how to use a mirror of ghcr.io and which Docker settings help on a poor connection.
- The images are also on Alibaba Cloud Container Registry, for mainland China. The installer downloads from whichever of the two answers faster from the machine (Alibaba Cloud in mainland China, ghcr.io elsewhere); `--images aliyun` or `--images ghcr` chooses by hand (running the install command again with it switches an existing install; settings and data stay). With Alibaba Cloud, PostgreSQL, Valkey and Caddy come from there too, since Docker Hub is hard to reach from mainland China. `--images REGISTRY` takes any other mirror of ghcr.io (Docker's `registry-mirrors` doesn't apply to ghcr.io).
- The help explains running the built-in Tailscale and Cloudflare Tunnel next to the server's own, and why ColTex shouldn't be given the server's tunnel token.
- When `~/.local/bin` isn't in `PATH`, the installer links `coltex` into `/usr/local/bin` if it can, or shows the line that adds it. When this user may not use Docker, it shows the `usermod` command.

### New

- `coltex cli reset-password <email>`: a new password for an account, from the server's terminal, signing it out everywhere.
- `coltex reset`: deletes all data and starts again from the setup page (asks you to type `reset` first).
- `coltex uninstall`: removes ColTex from the machine in one go: containers, database, data, images, the `coltex` command and its folder (asks you to type `uninstall` first; Docker stays).

## v0.0.2

Prebuilt images, your own AI agents over MCP, skills for the built-in AI agent, literature search, AI usage limits, 14 interface languages and a new installer.

### Upgrade

Run `coltex update`. Coming from v0.0.1, this first update still builds the images on your machine (the v0.0.1 `coltex` doesn't know about prebuilt images); every later one downloads them. To download right away instead, run the install command again: settings and data stay.

### New

**Install and update**
- Prebuilt images on ghcr.io for x86-64 and ARM64: installs and updates download them instead of building (`--build` still builds from source). The previous version's images are removed after an update.
- A new installer: it asks for the language (14 of them), the TeX Live edition and how people will reach ColTex (arrow keys), shows each step with a progress line and the download with a bar (its full size known from the start, with the time it has taken), and keeps the full output in `install.log`. A download that fails for any reason but missing images stops with an error instead of building the images locally (also in `coltex update`). `--lang` (e.g. `--lang ja`) answers the language for the installer, `coltex` and the setup page; `--local` skips the access question.

**AI**
- Permissions for AI agents, in Settings → AI agent or in the panel's model picker: **Manual** (the AI agent's draft waits for your review, as before), **Auto** (its draft is applied when it finishes, still compiled first and rolled back if the build gets worse) or **Full access** (also delete, move and rename files).
- ColTex is an MCP server for your own agents (Claude Code, Codex, Cursor, …): one address for all your projects, signed in with a personal token. They list your projects, read and search files, edit, compile and read the log, see the history, and read, add and answer comments. Your permission applies to them too; with Manual their edits become your suggestions, word by word, for review. Settings → AI agent creates the token and shows the configuration for each agent.
- Settings → AI agent shows your AI usage over the last 7, 30 or 90 days (per day and per model) and what is left of your limit.
- Personal tokens say what they are for (Git, MCP or both), can be read only, limited to some projects, and expire (30 days, 90 days, a year, or never).
- Skills: instructions in the Agent Skills format that the AI agent follows, personal or per project, used with `/name` and imported from folders or files. Settings → AI skills lists them and has a skills chat that helps you write one (built on the skill-creator skill). The AI agent checks your skills before a task and follows the one that fits.
- Usage limits per AI group: tokens and/or cost per person per day, week or month. Members see their usage under the message box.
- Admins can give one person their own models or limits (AI usage & access), which replace the group's while set.
- Conversations with the AI agent fold several steps in a row into one line, which opens to list them.

**Writing**
- References: search Crossref and arXiv by title, authors or keywords and add a paper to a `.bib` file in one click (pasting a DOI or arXiv id still adds it directly).
- Git: clone, pull and push projects with git, using personal tokens (Settings → Sync services, together with Zotero).
- The spelling dictionary is in the editor's settings: find or add words, letter headings and an index, import and export; changes reach open editors at once.

**Interface**
- 14 interface languages: English, Simplified and Traditional Chinese, Japanese, Korean, Spanish, French, German, Portuguese (Brazil), Italian, Russian, Turkish, Vietnamese and Indonesian (Settings → Appearance, or the sign-in page). A new browser starts in its own language. The help documentation, the README, the installer and `coltex` are translated too (`--lang`).
- Themes in colour: Light and Dark (blue), Forest and Moss (green), Sepia and Espresso (warm). Light is the default.

### Fixed
- With S3 storage, a file rewritten with the same size could be missed by the history, so undoing a version could work on stale text.

## v0.0.1

The first public release of ColTex, a self-hosted collaborative LaTeX editor with a built-in AI agent. It is an early version: please [open an issue](https://github.com/Lewen-Cai/coltex/issues) for anything that breaks or is hard to use.

### Install

```sh
curl -fsSL https://raw.githubusercontent.com/Lewen-Cai/coltex/main/install.sh | bash
```

Needs Docker on Linux or macOS, 2 CPU cores, 4 GB of memory and about 20 GB of free disk (the standard edition). See the [README](./README.md#install) for the options (`--domain`, `--tailscale`, `--cloudflare-token`, `--edition full`).

### What's in it

**Writing and compiling**
- Source and visual editing (Overleaf's visual editor, table editor and figure dialog), toolbar, symbol palette, outline, completions, code check, equation preview, spell checking, word count, project search and replace, Vim and Emacs keys.
- latexmk on a complete TeX Live, with the engine picked from the document (pdfLaTeX, XeLaTeX, LuaLaTeX; Chinese with ctex/xeCJK), PDF preview with SyncTeX, and compile errors marked in the source with hints.
- References from `.bib` files, by DOI or arXiv id, and from Zotero.

**Collaboration**
- Real-time editing, comments with @mentions, track changes (decisions can be undone; reviewers can withdraw their own suggestions), chat and notifications.
- Project roles: owner, editor, reviewer, viewer.
- Version history with saved versions and undoing one version's changes.

**AI agent**
- Reads the project and the compile log, drafts changes in a private copy, test-compiles them and shows a diff to apply in full or in part. Applying saves a version first and rolls back automatically if the build gets worse.
- API keys, subscription sign-in or your own OpenAI-compatible server; automatic choice between a light and a strong model; access per group; usage per person.
- Saved chats per project, the context window in view, and `/compact`.

**Projects and administration**
- Journal templates (IEEE, ACM, Springer LNCS, Elsevier, REVTeX, arXiv) and conversion between them; Overleaf zip import and export; linked files; tags, archive and trash.
- Invitation-only accounts, one system administrator, and admins who manage their own team.
- Monitoring, WebDAV backups (optionally encrypted), local or S3 storage, built-in Tailscale and Cloudflare Tunnel, English and Chinese interface.
- Two TeX Live editions: standard (default, about 9.6 GB) and full (with the package manuals, about 20 GB). `coltex update` moves to the latest release.

### Known limits
- Images are built on your machine on first install (about 10 to 30 minutes, mostly the TeX Live download); there are no prebuilt images yet.
- The compiler has no internet access by design, so packages outside TeX Live can't be installed at compile time. Put the files you need in the project.
