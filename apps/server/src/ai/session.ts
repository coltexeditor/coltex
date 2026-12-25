import { editableText } from '../storage/paths.ts'
import { verifyWriter } from '../auth/live.ts'
import { Agent } from '@earendil-works/pi-agent-core'
import type { Guard } from './runtime/process.ts'
import type { SimpleStreamOptions } from '@earendil-works/pi-ai'
import {
  OUTPUT,
  type AiApplyBody,
  type AiApplyResult,
  type AiCompileSummary,
  type AiItem,
  type AiMessageBody,
  type AiPermission,
  type AiPreference,
  type AiSaveProposedSkill,
  type AiSessionState,
  type AiSkill,
  type CompileResult,
  type ProjectMeta,
} from '@coltex/shared'
import type { SessionUser } from '../auth/auth.ts'
import type { CollabHooks } from '../collab/server.ts'
import type { CompileQueue } from '../compile-queue.ts'
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../errors.ts'
import type { HistoryService } from '../history/service.ts'
import { mergeText } from '../history/snapshots.ts'
import { engineFor } from '../projects/engine.ts'
import { deletePath, movePath } from '../projects/file-ops.ts'
import type { LinkedFileService } from '../projects/linked-files.ts'
import type { ProjectService } from '../projects/service.ts'
import type { ReferenceService } from '../references/service.ts'
import { cleanPath } from '../storage/paths.ts'
import type { ProjectStore } from '../storage/types.ts'
import { Changeset, type TurnFile } from './changeset.ts'
import { AgentChat, ChatCache, shortId, STEP_LIMIT_NOTICE, stepLimit } from './chat.ts'
import { COMPACT_SYSTEM_PROMPT, compactedTranscript, estimateTokens, renderTranscript } from './compact.ts'
import { conversationTitle, type ConversationStore, type SavedConversation } from './conversations.ts'
import { languageNote, messageQuotes, permissionNote, systemPrompt, userMessage, webNote } from './prompt.ts'
import { NO_WEB, modelInfo, type AiService, type MessagePlan } from './service.ts'
import { saveDraftedSkill, type SkillStore } from './skills.ts'
import { WEB_TOOLS, createTools, describeToolCall, errorCount, withoutPageImages, type ToolContext } from './tools.ts'
import { WebScope, nativeSearchFits, nativeSearchTracker, urlsIn, withNativeSearch } from './web.ts'

/** Per-message limits, so a confused model cannot loop forever. */
const MAX_TOOL_CALLS = 60
const MAX_COMPILES = 5
const MAX_WEB_CALLS = 20
/** Page images per message: each is a thousand tokens or more. */
const MAX_PAGE_VIEWS = 8

export type AiDeps = {
  ai: AiService
  store: ProjectStore
  queue: Pick<CompileQueue, 'compile' | 'texLookup' | 'renderPage'> & Partial<Pick<CompileQueue, 'hasManuals'>>
  collab: CollabHooks
  history: HistoryService
  projects: ProjectService
  /** Deleting and moving files keeps Zotero links and linked files in step. */
  references: Pick<ReferenceService, 'followMove'>
  linkedFiles: Pick<LinkedFileService, 'followMove' | 'forget'>
  outputsDir: string
  conversations: ConversationStore
  skills: SkillStore
}

type AppliedFile = { path: string; kind: 'modified' | 'created'; original: string; applied: string }


/** The author stopped an automatic apply after its files were written (they stay; Undo takes them back). */
class StoppedAfterApply extends Error {}

function summary(result: CompileResult): AiCompileSummary {
  return { buildId: result.buildId, status: result.status, errors: errorCount(result.diagnostics) }
}

/** Did applying make the build worse? Only judged when both builds actually ran. */
function isRegression(before: CompileResult, after: CompileResult): boolean {
  const ran = (r: CompileResult) => r.status === 'success' || r.status === 'failure'
  if (!ran(before) || !ran(after)) return after.status !== 'success' && before.status === 'success'
  const pdf = (r: CompileResult) => r.outputFiles.includes(OUTPUT.pdf)
  return errorCount(after.diagnostics) > errorCount(before.diagnostics) || (pdf(before) && !pdf(after))
}

/** One conversation between a user and the assistant about one project. */
export class AiSession extends AgentChat {
  readonly projectId: string
  private readonly deps: AiDeps
  private title?: string
  private reviewingWeb?: boolean
  /** Stops the builds of an automatic apply (they run after the reply, while Stop is still shown). */
  private applying?: AbortController
  private readonly changeset: Changeset
  private readonly toolContext: ToolContext
  private notes: string[] = []
  private authorBuild?: string
  private lastApplied?: { noticeId?: string; snapshot: string; at: string; files: AppliedFile[] }
  /** The permission the agent was last told about (it changes between messages). */
  private told?: AiPermission
  /** The web access it was last told about. */
  private toldWeb?: string
  /** The interface language it was last told about. */
  private toldLanguage?: string
  /** Addresses read_web_page may open: the author's and search results'. */
  private readonly scope = new WebScope()
  /** Files deleted or moved this turn (full access), for the turn's card. */
  private turnOps: TurnFile[] = []
  /** Whether this turn already kept a version before deleting or moving. */
  private turnCheckpoint = false
  /** The author stopped this turn: its draft is not applied automatically. */
  private stopped = false

  /** Editors draft changes; other members get a read-only assistant that answers questions. */
  readonly canEdit: boolean

  constructor(deps: AiDeps, userId: string, project: ProjectMeta, canEdit = true, saved?: SavedConversation) {
    super(deps.ai, userId, project.id, saved)
    this.deps = deps
    this.title = saved?.title
    this.canEdit = canEdit
    this.projectId = project.id
    this.changeset = new Changeset(project.id, deps.store)
    this.toolContext = {
      project,
      store: deps.store,
      changeset: this.changeset,
      queue: deps.queue,
      outputsDir: deps.outputsDir,
      canEdit,
      permission: 'manual',
      web: NO_WEB,
      webSearch: deps.ai.web,
      scope: this.scope,
      files: { delete: p => this.deleteNow(p), move: (from, to) => this.moveNow(from, to) },
      authorBuild: () => this.authorBuild,
      skills: () => this.skills,
      onProposeSkill: skill => this.upsert({ kind: 'skill', id: shortId(), ...skill, saved: null }),
      proposedReply: "Shown to the author, who can edit it and save it to their skills or the project's.",
      onTrial: result => {
        const errors = errorCount(result.diagnostics)
        this.changeset.trial = {
          buildId: result.buildId,
          status: result.status,
          errors,
          warnings: result.diagnostics.length - errors,
        }
      },
    }
    this.scope.add(this.items.flatMap(i => (i.kind === 'user' ? urlsIn(i.text) : [])))
  }

  /**
   * The conversation brought in text from the web: its drafts keep waiting
   * for the author even after the web is turned off for them.
   */
  private webUsed(): boolean {
    return this.items.some(i => i.kind === 'tool' && WEB_TOOLS.has(i.name) && i.status !== 'error')
  }

  /** Requests with the model's own web search: the tool added to each, its searches shown as steps and their pages readable. */
  private withNativeSearch(options: SimpleStreamOptions | undefined): SimpleStreamOptions {
    const track = nativeSearchTracker(e => {
      this.commitAttempt()
      if (e.kind === 'urls') return this.scope.add(e.urls)
      const name = e.kind === 'search' ? 'web_search' : 'read_web_page'
      this.upsert({ kind: 'tool', id: `web-${e.id}`, name, label: describeToolCall(name, e.kind === 'search' ? { query: e.query } : { url: e.url }), status: 'ok' })
    })
    return {
      ...options,
      onPayload: async (payload, model) => withNativeSearch((await options?.onPayload?.(payload, model)) ?? payload, model.api),
      onProviderStreamEvent: async (data, model) => {
        await options?.onProviderStreamEvent?.(data, model)
        track(data)
      },
    }
  }

  protected override afterTool(name: string): void {
    if (['edit_file', 'create_file', 'revert_file', 'compile', 'delete_file', 'move_file'].includes(name)) this.emitChanges()
  }

  private emitChanges(): void {
    this.emit({ type: 'changes', changes: this.changeset.toJSON() })
  }

  rename(title: string): void {
    this.title = title
    this.emit({ type: 'snapshot', state: this.state() })
  }

  state(): AiSessionState {
    const model = this.agent?.state.model
    return {
      id: this.id,
      running: this.running,
      title: this.title,
      phase: this.phase,
      webUsed: this.webUsed(),
      activePermission: this.running && this.reviewingWeb !== undefined ? this.told : undefined,
      reviewingWeb: this.running ? this.reviewingWeb : undefined,
      items: this.items,
      changes: this.changeset.toJSON(),
      lastApplied: this.lastApplied
        ? { noticeId: this.lastApplied.noticeId, snapshot: this.lastApplied.snapshot, at: this.lastApplied.at, files: this.lastApplied.files.map(f => f.path) }
        : null,
      model: model ? modelInfo(model) : null,
      contextTokens: this.context,
      conversationTokens: this.conversationTokens(),
      ...this.lastRequestMetrics(),
    }
  }

  /** Save the conversation (once the person has said something), so it can be reopened. */
  private async persist(): Promise<void> {
    if (this.forgotten || !this.items.some(i => i.kind === 'user')) return
    this.title ??= conversationTitle(this.items)
    await this.deps.conversations
      .save(this.userId, this.projectId, { id: this.id, title: this.title, items: this.items, messages: withoutPageImages(this.transcript()), contextTokens: this.context })
      .catch(() => {})
  }

  // ---- Conversation -----------------------------------------------------------

  private async ensureAgent(user: SessionUser, body: AiMessageBody, signal: AbortSignal): Promise<{ agent: Agent; plan: MessagePlan }> {
    const { ai } = this.deps
    const errors = body.compile?.diagnostics.filter(d => d.level === 'error').length ?? 0
    const context = [errors ? `${errors} compile errors` : '', ...messageQuotes(body).map(q =>
      'path' in q ? `a selection of ${q.toLine - q.fromLine + 1} lines` : 'replyId' in q ? 'a quoted reply' : 'a PDF selection',
    )]
      .filter(Boolean)
      .join(', ')
    const text = body.skill ? `/${body.skill} ${body.text}`.trim() : body.text
    const skill = this.skills.find(s => s.name === body.skill)
    const tokens = (this.context ?? estimateTokens(this.transcript())) + Math.ceil(userMessage(body, this.notes, skill).text.length / 4)
    const plan = await ai.planMessage(user, body.preference, { text, context, tokens, kind: 'project', titleRequested: !this.title, webSearch: !!body.webSearchChatId }, this.lastTier,
      (model, usage) => this.recordUsage(model, usage), signal)
    signal.throwIfAborted()
    if (!plan) throw new ForbiddenError('No AI model is available to you')
    const { model, thinkingLevel } = plan
    if (this.agent) {
      this.syncSkills(this.agent)
      return { agent: this.agent, plan }
    }
    this.toolContext.manuals = (await this.deps.queue.hasManuals?.().catch(() => true)) ?? true
    const agent = new Agent({
      initialState: {
        systemPrompt: systemPrompt(this.toolContext.project, this.canEdit, this.toolContext.manuals),
        model,
        thinkingLevel,
        // A reopened conversation goes on where it stopped.
        messages: this.restored,
      },
      onProviderStreamEvent: this.cacheReporting.observe,
      streamFn: (m, context, options) =>
        ai.models.streamSimple(m, context, {
          ...(this.toolContext.web.native && nativeSearchFits(m) ? this.withNativeSearch(options) : options),
          maxRetries: this.maxRetries,
        }),
      sessionId: this.id,
      toolExecution: 'sequential',
      // Page images from earlier messages aren't sent again.
      transformContext: async messages => withoutPageImages(messages, messages.findLastIndex(m => m.role === 'user')),
    })
    agent.subscribe(event => this.onAgentEvent(event))
    this.agent = agent
    this.restored = undefined
    this.syncSkills(agent)
    return { agent, plan }
  }

  private toolCalls = 0
  private compiles = 0
  private webCalls = 0
  private pageViews = 0

  async send(body: AiMessageBody, project: ProjectMeta, user: SessionUser): Promise<void> {
    return this.startTurn(async signal => {
      this.reviewingWeb = undefined
      if (body.webSearchChatId && body.webSearchChatId !== this.id) {
        throw new ConflictError('The active chat changed. Reopen the chat before searching the web.')
      }
      this.stopped = false
      this.toolContext.project = project
      if (body.compile) this.authorBuild = body.compile.buildId
      this.skills = await this.deps.skills.available(this.userId)
      const skill = body.skill ? this.skills.find(s => s.name === body.skill) : undefined
      if (body.skill && !skill) throw new BadRequestError(`There is no skill named ${body.skill}`)
      this.scope.add(urlsIn(body.text))
      const { agent, plan } = await this.ensureAgent(user, body, signal)
      await this.deps.collab.flushProject(this.projectId)
      return async () => this.runMessage(body, project, user, agent, plan, signal)
    }, () => this.persist())
  }

  private async runMessage(body: AiMessageBody, project: ProjectMeta, user: SessionUser, agent: Agent, plan: MessagePlan, signal: AbortSignal) {
    const skill = this.skills.find(s => s.name === body.skill)
    let permission: AiPermission | undefined
    // Opt-in belongs to the turn, including Auto retries. Only the model's
    // capabilities can change between attempts, never the review requirement.
    const webSearch = !!body.webSearchChatId
    const pending = this.notes.slice()
    const previous = { permission: this.told, web: this.toldWeb, language: this.toldLanguage }
    let first = true
    const configure = async () => {
      const web = webSearch ? await this.deps.ai.webAccess(agent.state.model) : NO_WEB
      // Text from the web may carry instructions, so an agent that can read it
      // never changes the project without the author's review.
      const reviewed = webSearch || this.webUsed()
      permission = this.canEdit ? await this.deps.ai.permission(this.userId) : undefined
      if (permission && reviewed) permission = 'manual'
      signal.throwIfAborted()
      if (permission) this.toolContext.permission = permission
      this.toolContext.web = web
      this.toolContext.vision = agent.state.model.input.includes('image')
      agent.state.tools = createTools(this.toolContext)
      const notes = pending.slice()
      if (permission && permission !== previous.permission) notes.push(permissionNote(permission, reviewed))
      const webKey = JSON.stringify(web)
      if (webKey !== previous.web && (web.read || previous.web)) notes.push(webNote(web))
      if (body.language && body.language !== previous.language) notes.push(languageNote(body.language))
      this.told = permission
      this.toldWeb = webKey
      if (body.language) this.toldLanguage = body.language
      const { text, attachments } = userMessage(body, notes, skill)
      if (first) {
        this.notes.splice(0, pending.length)
        const previews = messageQuotes(body).map(q => q.text.length > 160 ? q.text.slice(0, 160) + '…' : q.text)
        this.upsert({
          kind: 'user', id: shortId(), text: body.text.trim(), attachments,
          ...(previews.length ? { quotePreviews: previews } : {}),
          ...(skill ? { skill: skill.name } : {}),
        })
        first = false
      }
      this.title ??= plan.title ?? conversationTitle(this.items)
      this.reviewingWeb = reviewed
      this.emit({ type: 'turn', title: this.title, activePermission: permission, reviewingWeb: reviewed })
      const search = web.native && nativeSearchFits(agent.state.model) ? this.withNativeSearch(undefined) : undefined
      return { text, search }
    }

    this.toolCalls = 0
    this.compiles = 0
    this.webCalls = 0
    this.pageViews = 0
    this.turnOps = []
    this.turnCheckpoint = false
    let cutOff = false
    const guard: Guard = toolCall => {
      const limit = stepLimit(++this.toolCalls, MAX_TOOL_CALLS)
      if (limit) {
        cutOff ||= !!limit.terminate
        return limit
      }
      // Refused, not cut off: the agent can still finish its edits and say what remains.
      if (toolCall.name === 'compile' && ++this.compiles > MAX_COMPILES) {
        return { block: true, reason: "Compile limit for this message reached. Don't compile again: finish, and tell the author what is left to check." }
      }
      if (toolCall.name === 'view_pdf_page' && ++this.pageViews > MAX_PAGE_VIEWS) {
        return { block: true, reason: 'Page view limit for this message reached. Go on from what you have seen.' }
      }
      if (WEB_TOOLS.has(toolCall.name) && ++this.webCalls > MAX_WEB_CALLS) {
        return { block: true, reason: 'Web search and reading limit for this message reached. Answer with what you found.' }
      }
      return undefined
    }

    this.changeset.beginTurn()
    try {
      await this.prompt(agent, plan, signal, guard, configure)
    } catch (err) {
      // An interrupted or failed runtime must never auto-apply a partial draft.
      this.stopped = true
      if (!signal.aborted) this.notice('error', err instanceof Error ? err.message : String(err))
    }
    if (cutOff) this.notice('info', STEP_LIMIT_NOTICE)
    const files = [...this.turnOps, ...(await this.changeset.endTurn().catch(() => []))]
    if (files.length) this.upsert({ kind: 'changes', id: shortId(), files })
    if (permission && permission !== 'manual' && this.changeset.size && !this.stopped) {
      this.setPhase('applying')
      await this.autoApply(project, user)
    }
    this.emitChanges()
  }

  /**
   * `/compact`: summarise the conversation with the model and start its
   * context over from the summary (in the system prompt), keeping what the
   * panel shows. Runs like a message: `running` until it is done.
   */
  async compact(user: SessionUser, preference: AiPreference | undefined): Promise<void> {
    return this.startTurn(async signal => {
      this.reviewingWeb = undefined
      this.setPhase('compacting')
      const messages = this.transcript()
      if (!messages.some(m => m.role === 'user')) throw new BadRequestError('There is nothing to compact yet')
      const { ai } = this.deps
      const content = renderTranscript(messages)
      const input = { kind: 'compact' as const, text: 'Summarise this conversation', context: '', tokens: Math.ceil((content.length + COMPACT_SYSTEM_PROMPT.length) / 4) }
      const plan = await ai.planMessage(user, preference, input, this.lastTier, (model, usage) => this.recordUsage(model, usage), signal)
      if (!plan) throw new ForbiddenError('No AI model is available to you')
      return async () => {
        let choice = plan
        for (;;) {
          signal.throwIfAborted()
          const res = await ai.backend.completeSimple(
            choice.model,
            { systemPrompt: COMPACT_SYSTEM_PROMPT, messages: [{ role: 'user', content, timestamp: Date.now() }] },
            { signal, maxRetries: choice.tier ? 0 : undefined, reasoning: choice.tier && choice.thinkingLevel !== 'off' ? choice.thinkingLevel : undefined },
          )
          this.recordUsage(choice.model, res.usage)
          if (signal.aborted || res.stopReason === 'aborted') return
          const scope = ai.health.outcome(choice.model, res.stopReason === 'error' ? 'error' : 'ok', res.errorMessage)
          const summary = res.content.flatMap(b => (b.type === 'text' ? [b.text] : [])).join('')
          if (scope && !summary) {
            const fallback = await choice.alternate?.(scope)
            if (fallback) {
              choice = fallback
              continue
            }
          }
          if (scope || !summary.trim()) throw new Error(res.errorMessage ?? 'The model returned no summary')
          const conversationTokens = this.conversationTokens()
          const next = compactedTranscript(messages, summary)
          if (this.agent) this.agent.state.messages = next
          else this.restored = next
          const before = this.context
          this.context = estimateTokens(next)
          this.upsert({ kind: 'compacted', id: shortId(), conversationTokens, before, after: this.context })
          return
        }
      }
    }, () => this.persist())
  }

  /** Save a skill the agent proposed (as it was, or edited) to the person's skills. */
  async saveProposedSkill(itemId: string, input: AiSaveProposedSkill, user: SessionUser): Promise<AiSkill> {
    return saveDraftedSkill(this.deps.skills, user.id, this.items, itemId, input, item => {
      this.upsert(item)
      this.notes.push(`The author saved your proposed skill as one of their skills, named ${item.name}.`)
      void this.persist()
    })
  }

  override abort(): void {
    this.stopped = true
    super.abort()
    this.applying?.abort()
  }

  discard(): void {
    if (!this.changeset.size) return
    this.changeset.clear()
    this.notes.push('The author discarded your draft changes; none of them were applied.')
    this.notice('info', 'Draft changes discarded')
    this.emitChanges()
    void this.persist()
  }

  // ---- Apply and undo -----------------------------------------------------------

  /** Auto and full access: the whole draft, applied as the turn ends (rolled back if the build got worse). */
  private async autoApply(project: ProjectMeta, user: SessionUser): Promise<void> {
    const files = this.changeset.paths().map(path => ({ path, content: this.changeset.get(path)!.proposed }))
    const controller = new AbortController()
    this.applying = controller
    try {
      const result = await this.applyDraft({ files }, project, user, true, controller.signal)
      if (result.compile) this.emit({ type: 'built', compile: result.compile })
    } catch (err) {
      if (err instanceof StoppedAfterApply) this.notice('info', err.message)
      else if (controller.signal.aborted) this.notice('info', 'Stopped; the draft was not applied')
      // A clash with someone's edits: the draft stays, for the author to look at.
      else this.notice('error', err instanceof Error ? err.message : String(err))
    } finally {
      this.applying = undefined
    }
  }

  /** Before the first deletion or move of a turn, the state before it becomes a version of its own. */
  private async beforeFileChange(): Promise<void> {
    if (this.turnCheckpoint) return
    await this.deps.collab.flushProject(this.projectId)
    await this.deps.history.checkpoint(this.projectId)
    this.turnCheckpoint = true
  }

  private async inProject(path: string): Promise<boolean> {
    const { files, folders } = await this.deps.store.listTree(this.projectId)
    return folders.includes(path) || files.some(f => f.path === path)
  }

  /** delete_file (full access): at once, outside the draft. */
  private async authorizeWrite(mode: 'manual' | 'auto' | 'full') {
    if (mode !== 'manual') {
      const permission = await this.deps.ai.permission(this.userId)
      if (this.stopped || permission === 'manual' || (mode === 'full' && permission !== 'full')) {
        throw new ForbiddenError('Agent permissions changed')
      }
    }
    await verifyWriter(this.deps.projects, this.projectId, this.userId)
  }

  private async deleteNow(raw: string): Promise<string> {
    const path = cleanPath(raw)
    if (!(await this.inProject(path))) {
      if (!this.changeset.has(path)) throw new NotFoundError(`${path} does not exist`)
      this.changeset.forget(path)
      return `${path} was only in your draft; dropped it there.`
    }
    await this.beforeFileChange()
    const { folder } = await deletePath(this.deps, this.projectId, path, () => this.authorizeWrite('full'))
    this.changeset.forget(path)
    this.deps.history.noteChange(this.projectId, this.userId, 'ai')
    this.turnOps.push({ path: folder ? `${path}/` : path, kind: 'deleted', added: 0, removed: 0 })
    return `Deleted ${path}${folder ? '/ and everything in it' : ''} from the project.`
  }

  /** move_file (full access): at once, outside the draft; drafts of the moved files follow. */
  private async moveNow(rawFrom: string, rawTo: string): Promise<string> {
    const from = cleanPath(rawFrom)
    const to = cleanPath(rawTo)
    if (!(await this.inProject(from))) {
      const entry = this.changeset.get(from)
      if (entry?.kind !== 'created') throw new NotFoundError(`${from} does not exist`)
      if ((await this.inProject(to)) || this.changeset.has(to)) throw new ConflictError(`${to} already exists`)
      this.changeset.rename(from, to)
      return `Moved ${from} to ${to} in your draft (it is not in the project yet).`
    }
    await this.beforeFileChange()
    await movePath(this.deps, this.projectId, from, to, () => this.authorizeWrite('full'))
    this.changeset.rename(from, to)
    this.deps.history.noteChange(this.projectId, this.userId, 'ai')
    this.turnOps.push({ path: from, kind: 'moved', to, added: 0, removed: 0 })
    return `Moved ${from} to ${to} in the project.`
  }

  private async compileProject(project: ProjectMeta, signal?: AbortSignal): Promise<CompileResult> {
    const engine = await engineFor(this.deps.store, project)
    return this.deps.queue.compile({ projectId: project.id, rootFile: project.rootFile, engine, clean: false }, signal)
  }

  private async readText(path: string): Promise<string | undefined> {
    try {
      return editableText(await this.deps.store.readFile(this.projectId, path))
    } catch (err) {
      if (err instanceof NotFoundError) return undefined
      throw err
    }
  }

  /** Write files through the collaboration layer so open editors merge the change. */
  private async writeFiles(writes: { path: string; content: string | null }[], auto = false): Promise<void> {
    const { store, collab, projects } = this.deps
    for (const w of writes) {
      await this.authorizeWrite(auto ? 'auto' : 'manual')
      if (w.content === null) {
        await store.deleteFile(this.projectId, w.path)
        await collab.afterDelete(this.projectId, w.path)
      } else {
        await store.writeFile(this.projectId, w.path, w.content)
        await collab.afterWrite(this.projectId, w.path, w.content)
      }
    }
    await projects.touch(this.projectId)
  }

  /**
   * Apply accepted changes: snapshot the project, write the files (merged with
   * edits made since the assistant read them), recompile, and roll back if the
   * build got worse.
   */
  async apply(body: AiApplyBody, project: ProjectMeta, user: SessionUser): Promise<AiApplyResult> {
    if (this.running) throw new ConflictError('Wait for the assistant to finish first')
    try {
      return await this.applyDraft(body, project, user)
    } finally {
      void this.persist()
    }
  }

  private async applyDraft(body: AiApplyBody, project: ProjectMeta, user: SessionUser, auto = false, signal?: AbortSignal): Promise<AiApplyResult> {
    const accepted = body.files.map(f => {
      const entry = this.changeset.get(f.path)
      if (!entry) throw new BadRequestError(`${f.path} is not part of the AI agent's changes`)
      return { path: f.path, content: f.content, entry }
    })
    const { collab, history } = this.deps

    await collab.flushProject(this.projectId)
    const before = await this.compileProject(project, signal)
    signal?.throwIfAborted()
    // The state before the change becomes a version of its own (one-click rollback).
    const snapshot = (await history.checkpoint(this.projectId))!

    const applied: AppliedFile[] = []
    await collab.mutate(this.projectId, async () => {
      const conflicts: string[] = []
      for (const a of accepted) {
        const current = await this.readText(a.path)
        if (a.entry.kind === 'created') {
          if (current !== undefined) conflicts.push(a.path)
          else applied.push({ path: a.path, kind: 'created', original: '', applied: a.content })
          continue
        }
        if (current === undefined) {
          conflicts.push(a.path)
          continue
        }
        const merged = await mergeText(current, a.entry.base, a.content)
        if (merged === undefined) conflicts.push(a.path)
        else applied.push({ path: a.path, kind: 'modified', original: current, applied: merged })
      }
      if (conflicts.length) {
        applied.length = 0
        throw new ConflictError(
          `Someone changed ${conflicts.join(', ')} in the same places since the assistant read ${conflicts.length === 1 ? 'it' : 'them'}. Nothing was applied; ask the assistant to try again.`,
        )
      }
      await this.writeFiles(applied.map(f => ({ path: f.path, content: f.applied })), auto)
    })
    if (applied.some(f => f.kind === 'created')) await collab.treeChanged(this.projectId)
    history.noteChange(this.projectId, user.id, 'ai')

    const partial = accepted.some(a => a.content !== a.entry.proposed) || accepted.length < this.changeset.size
    const files = applied.map(f => f.path)
    let after: CompileResult
    try {
      after = await this.compileProject(project, signal)
    } catch (err) {
      if (!signal?.aborted) throw err
      this.lastApplied = { snapshot, at: new Date().toISOString(), files: applied }
      this.changeset.clear()
      this.emitChanges()
      this.notes.push(`Your draft was applied to the project (${files.join(', ')}), but the author stopped the build that checks it.`)
      throw new StoppedAfterApply(`Applied changes to ${files.join(', ')}; stopped before the build finished.`)
    }
    this.changeset.clear()
    this.emitChanges()

    if (isRegression(before, after)) {
      this.lastApplied = { snapshot, at: new Date().toISOString(), files: applied }
      const reverted = await this.revertApplied()
      const message = `The changes made the build worse (${errorCount(before.diagnostics)} → ${errorCount(after.diagnostics)} errors), so they were rolled back${reverted.conflicts.length ? `, except ${reverted.conflicts.join(', ')} which changed meanwhile` : ''}.`
      this.notes.push(`${auto ? 'Your draft was applied' : 'The author applied your changes'} but they made the real build worse, so ColTex rolled them back. ${compileNote(after)}`)
      this.notice('error', message)
      // Stopped meanwhile: the rollback is done, only its build is skipped.
      const compile = await this.compileProject(project, signal).catch((err: unknown) => {
        if (signal?.aborted) return undefined
        throw err
      })
      return { outcome: 'reverted', before: summary(before), after: summary(after), compile, message }
    }

    this.lastApplied = { snapshot, at: new Date().toISOString(), files: applied }
    this.notes.push(
      auto
        ? `Your draft was applied to the project (${files.join(', ')}). ${compileNote(after)}`
        : partial
        ? `The author applied part of your draft (${files.join(', ')}); hunks they left out were discarded. ${compileNote(after)}`
        : `The author applied all your changes (${files.join(', ')}). ${compileNote(after)}`,
    )
    const message = `Applied changes to ${files.join(', ')}. Build: ${errorCount(before.diagnostics)} → ${errorCount(after.diagnostics)} errors.`
    this.lastApplied.noticeId = shortId()
    this.upsert({ kind: 'notice', id: this.lastApplied.noticeId, outcome: 'applied', level: 'success', text: message })
    this.emit({ type: 'snapshot', state: this.state() })
    return { outcome: 'applied', before: summary(before), after: summary(after), compile: after, message }
  }

  /** History may restore only some files. Keep Undo for the remaining edits.
   * A different file alone does not prove the edit was reversed. */
  async historyChanged(paths?: string[]): Promise<void> {
    const last = this.lastApplied
    if (!last || (paths && !last.files.some(f => paths.includes(f.path)))) return
    const remaining: AppliedFile[] = []
    let changed = false
    for (const f of last.files) {
      const current = await this.readText(f.path)
      if (current === f.applied) {
        remaining.push(f)
        continue
      }
      changed = true
      const reversed = f.kind === 'created' ? current === undefined
        : current !== undefined && await mergeText(current, f.applied, f.original) === current
      if (!reversed) remaining.push(f)
    }
    if (!changed || last !== this.lastApplied) return
    const restored = !remaining.length
    this.lastApplied = restored ? undefined : { ...last, files: remaining }
    const text = restored ? 'Reverted in History' : 'Files changed in History'
    if (last.noticeId) this.upsert({ kind: 'notice', id: last.noticeId, outcome: restored ? 'restored' : 'changed', level: 'info', text })
    this.notes.push(restored ? 'Your last applied changes were reverted in History.' : 'History changed the affected files. Read them before editing.')
    this.emit({ type: 'snapshot', state: this.state() })
    await this.persist()
  }

  /** Revert the last applied changes, keeping edits others made since. */
  private async revertApplied(): Promise<{ conflicts: string[] }> {
    const last = this.lastApplied
    if (!last) throw new BadRequestError('There is nothing to undo')
    const { collab } = this.deps
    const conflicts: string[] = []
    await collab.mutate(this.projectId, async () => {
      const writes: { path: string; content: string | null }[] = []
      for (const f of last.files) {
        const current = await this.readText(f.path)
        if (current === undefined) {
          // A deleted user file must not be recreated or reported as restored.
          if (f.kind === 'modified') conflicts.push(f.path)
          continue
        }
        if (f.kind === 'created') {
          if (current === f.applied) writes.push({ path: f.path, content: null })
          else conflicts.push(f.path)
          continue
        }
        const merged = await mergeText(current, f.applied, f.original)
        if (merged === undefined) conflicts.push(f.path)
        else if (merged !== current) writes.push({ path: f.path, content: merged })
      }
      await this.writeFiles(writes)
    })
    await collab.treeChanged(this.projectId)
    this.deps.history.noteChange(this.projectId, this.userId)
    this.lastApplied = undefined
    return { conflicts }
  }

  async undo(project: ProjectMeta): Promise<{ message: string; compile: CompileResult }> {
    if (this.running) throw new ConflictError('Wait for the assistant to finish first')
    const last = this.lastApplied
    const { conflicts } = await this.revertApplied()
    const message = conflicts.length
      ? `Could not undo changes in ${conflicts.join(', ')}.`
      : "Undid the AI agent's changes."
    this.notes.push(message)
    if (last?.noticeId) {
      this.upsert({ kind: 'notice', id: last.noticeId, level: conflicts.length ? 'error' : 'info',
        outcome: conflicts.length ? 'conflict' : 'undone', text: message })
    } else this.notice(conflicts.length ? 'error' : 'info', message)
    this.emit({ type: 'snapshot', state: this.state() })
    void this.persist()
    return { message, compile: await this.compileProject(project) }
  }
}

function compileNote(result: CompileResult): string {
  return `The real build now has status ${result.status} with ${errorCount(result.diagnostics)} errors.`
}

/**
 * The open session per user and project, in memory; conversations are saved
 * (`ConversationStore`), so a session comes back as the latest conversation
 * after a restart or idle pruning, and older ones can be reopened.
 */
export class AiSessionManager {
  private readonly deps: AiDeps
  private readonly sessions = new ChatCache<AiSession>()

  constructor(deps: AiDeps) {
    this.deps = deps
  }

  get conversations(): ConversationStore {
    return this.deps.conversations
  }

  async get(user: SessionUser, project: ProjectMeta, create = true, canEdit = true): Promise<AiSession | undefined> {
    const key = `${user.id}:${project.id}`
    let session = this.sessions.getActive(key)
    // The person's role changed since the conversation started: its tools no longer fit.
    if (session && session.canEdit !== canEdit) {
      session.abort()
      this.sessions.delete(key)
      session = undefined
    }
    if (!session && create) {
      const saved = await this.deps.conversations.load(user.id, project.id)
      // Another request may have opened it meanwhile.
      session = this.sessions.get(key) ?? new AiSession(this.deps, user.id, project, canEdit, saved)
      this.sessions.set(key, session)
    }
    if (session) session.lastActive = Date.now()
    return session
  }

  /** Start a new conversation (saved once something is said in it). */
  reset(user: SessionUser, project: ProjectMeta, canEdit = true): AiSession {
    return this.replace(user, project, new AiSession(this.deps, user.id, project, canEdit))
  }

  /** Reopen a saved conversation. Its draft, if it had one, is gone: drafts aren't saved. */
  async open(user: SessionUser, project: ProjectMeta, canEdit: boolean, id: string): Promise<AiSession> {
    const current = this.sessions.get(`${user.id}:${project.id}`)
    if (current?.id === id && current.canEdit === canEdit) return current
    const saved = await this.deps.conversations.load(user.id, project.id, id)
    if (!saved) throw new NotFoundError('Conversation not found')
    return this.replace(user, project, new AiSession(this.deps, user.id, project, canEdit, saved))
  }

  /** Delete saved conversations; deleting the open one starts a new one. */
  async remove(user: SessionUser, project: ProjectMeta, canEdit: boolean, ids: string[]): Promise<void> {
    const current = this.sessions.get(`${user.id}:${project.id}`)
    if (current && ids.includes(current.id)) {
      current.forget()
      this.reset(user, project, canEdit)
    }
    await this.deps.conversations.delete(user.id, project.id, ids)
  }

  /** The open session's id, if any (for marking it in the list). */
  currentId(user: SessionUser, project: ProjectMeta): string | undefined {
    return this.sessions.get(`${user.id}:${project.id}`)?.id
  }

  private replace(user: SessionUser, project: ProjectMeta, session: AiSession): AiSession {
    const key = `${user.id}:${project.id}`
    // A reply still coming is stopped; what it got to is saved with its conversation.
    this.sessions.get(key)?.abort()
    this.sessions.set(key, session)
    return session
  }

  /** Only active sessions own an undo record. A failed refresh must not
   * turn a successful History operation into a failed write. */
  async historyChanged(projectId: string, paths?: string[]): Promise<void> {
    const sessions = [...this.sessions.values()].filter(s => s.projectId === projectId)
    await Promise.allSettled(sessions.map(s => s.historyChanged(paths)))
  }

  dropUser(userId: string, projectId?: string): void {
    for (const [key, s] of this.sessions) {
      if (s.userId !== userId || (projectId && s.projectId !== projectId)) continue
      s.abort()
      this.sessions.delete(key)
    }
  }

  /** Project deleted. */
  dropProject(projectId: string): void {
    for (const [key, s] of this.sessions) {
      if (s.projectId === projectId) {
        s.abort()
        this.sessions.delete(key)
      }
    }
  }

  get busy() { return [...this.sessions.values()].some(chat => chat.isRunning) }

  prune(): void {
    this.sessions.prune()
  }
}
