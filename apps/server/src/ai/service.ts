import crypto from 'node:crypto'
import { and, asc, count, desc, eq, gte, sql } from 'drizzle-orm'
import {
  clampThinkingLevel,
  createModels,
  getSupportedThinkingLevels,
  type Api,
  type AuthEvent,
  type AuthPrompt,
  type AuthType,
  type CredentialStore,
  type Model,
  type MutableModels,
  type Usage,
} from '@earendil-works/pi-ai'
import { builtinProviders } from '@earendil-works/pi-ai/providers/all'
import { providerProbe, runProbe } from './provider-check.ts'
import { customProvider } from './runtime/provider.ts'
import type { PiProcess } from './runtime/process.ts'
import type { ChatModel } from './runtime/wire.ts'
import {
  AiAccessPolicy,
  AiUsageLimits,
  NO_AI_LIMITS,
  type AiAllowance,
  AiSettings,
  autoThinking,
  ThinkingLevel,
  type AiAdminState,
  type AiAutoRouting,
  type AiGroup,
  type AiGroupBody,
  type AiSettingsPatch,
  type AiLoginState,
  type AiModelInfo,
  type AiModelRef,
  type AiPermission,
  type AiPreference,
  type AiProviderCheck,
  type AiProviderStatus,
  type AiStatus,
  type AiUsageReport,
  type AiUserCustom,
  type AiUserRow,
  type CustomAiProvider,
  type WebSearchService,
  type WebSearchTestResult,
} from '@coltex/shared'
import type { SessionUser } from '../auth/auth.ts'
import type { Db } from '../db/client.ts'
import { aiGroups, aiPermissions, aiPreferences, aiUsage, aiUserGroups, aiUserSettings, appSettings, user } from '../db/schema.ts'
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../errors.ts'
import { ProviderHealth, type FailureScope } from './health.ts'
import { judgePrompt, parseTier, requiredTools, type RoutingInput, type Tier } from './routing.ts'
import { NATIVE_SEARCH, SERVICE_NAMES, WebSearch, nativeSearchFits, type WebDeps } from './web.ts'

const SETTINGS_KEY = 'ai'
const DEVICE_ID_KEY = 'ai-device-id'
/** Logins left unanswered this long are cancelled. */
const LOGIN_TTL_MS = 15 * 60_000

function thinkingFor(model: ChatModel, level: ThinkingLevel) {
  return model.clamped?.[level] ?? clampThinkingLevel(model, level)
}

function autoLevel(role: keyof AiAutoRouting, model: ChatModel, saved?: ThinkingLevel) {
  return autoThinking(role, model.levels ?? getSupportedThinkingLevels(model), saved)?.value
}

export function modelInfo(model: Model<Api>): AiModelInfo {
  return {
    provider: model.provider,
    id: model.id,
    name: model.name,
    // A self-hosted model's limits are its server's (see customProvider): unknown here.
    contextWindow: model.maxTokens === 0 ? 0 : model.contextWindow,
    reasoning: model.reasoning,
    localService: (model as ChatModel).localService,
    defaultThinking: (model as ChatModel).defaultThinking,
    thinkingLevels: (model as ChatModel).levels ?? getSupportedThinkingLevels(model),
  }
}

/** Search services' API keys live with the providers' credentials (encrypted), under these ids. */
const webKeyId = (service: WebSearchService) => `web-search:${service}`

/**
 * What the AI agent may do on the web for one person and model: search with
 * the admin's search service (`search`, unless the model searches by itself:
 * `native`), and read pages (`read`).
 */
export type WebAccess = { search: WebSearchService | null; native: boolean; read: boolean }
export const NO_WEB: WebAccess = { search: null, native: false, read: false }

/**
 * The search service in use is one of those connected (the first one when
 * none is chosen); settings from before several could be connected list
 * only the one in use.
 */
function withServices(settings: AiSettings): AiSettings {
  const { web } = settings
  const services = [...new Set([...web.services, ...(web.search ? [web.search] : [])])]
  return { ...settings, web: { ...web, services, search: web.search ?? services[0] ?? null } }
}

/** The thinking level used until someone picks one: a middle setting, adjusted to the model. */
const DEFAULT_THINKING = 'medium'

const sameModel = (a: AiModelRef, b: { provider: string; id: string }) => a.provider === b.provider && a.id === b.id

export function policyAllows(policy: AiAccessPolicy, model: { provider: string; id: string }): boolean {
  if (policy.mode === 'all') return true
  if (policy.mode === 'none') return false
  return policy.providers.includes(model.provider) || policy.models.some(m => sameModel(m, model))
}

/** What a person may use and what they picked, resolved against what is configured now. */
export type AiChoice = { model: Model<Api>; thinkingLevel: ThinkingLevel }

/** Only a Light plan can offer one alternate. It is checked again at use. */
export type MessagePlan = AiChoice & {
  tier?: Tier
  alternate?: (scope: FailureScope) => Promise<MessagePlan | undefined>
}

/** The judge must be quick; on timeout the message goes to the strong model. */
const JUDGE_TIMEOUT_MS = 20_000

type PendingPrompt = { id: string; prompt: AuthPrompt; resolve: (value: string) => void; reject: (err: Error) => void }

/** Bridges pi-ai's interactive login callbacks to request/response polling from the admin page. */
class LoginSession {
  readonly id = crypto.randomUUID()
  readonly providerId: string
  readonly type: AuthType
  readonly controller = new AbortController()
  readonly startedAt = Date.now()
  status: AiLoginState['status'] = 'running'
  error?: string
  events: AiLoginState['events'] = []
  pending?: PendingPrompt
  private openRouterCode = false

  constructor(providerId: string, type: AuthType) {
    this.providerId = providerId
    this.type = type
  }

  notify(event: AuthEvent): void {
    // Pi runs on the server. Use OpenRouter's headless flow so the admin's
    // browser never has to reach Pi's loopback listener. Pi still owns PKCE,
    // the manual-code prompt, the exchange and credential storage.
    if (this.providerId === 'openrouter' && this.type === 'oauth') {
      if (event.type === 'progress' && event.message.startsWith('Listening for OpenRouter OAuth callback')) return
      if (event.type === 'auth_url') {
        const url = new URL(event.url)
        if (url.origin === 'https://openrouter.ai' && url.pathname === '/auth' &&
          url.searchParams.get('code_challenge_method') === 'S256' && url.searchParams.get('code_challenge')) {
          url.searchParams.delete('callback_url')
          url.searchParams.set('key_label', 'ColTex')
          this.openRouterCode = true
          this.events.push({ type: 'auth_url', url: url.href })
          return
        }
      }
    }
    if (event.type === 'device_code') {
      this.events.push({ type: 'device_code', userCode: event.userCode, verificationUri: event.verificationUri })
    } else if (event.type === 'info') {
      this.events.push({ type: 'info', message: event.message, links: event.links?.map(l => ({ ...l })) })
    } else {
      this.events.push({ ...event })
    }
  }

  prompt(prompt: AuthPrompt): Promise<string> {
    return new Promise((resolve, reject) => {
      const pending: PendingPrompt = { id: crypto.randomUUID(), prompt, resolve, reject }
      this.pending = pending
      // A manual-code prompt may be resolved out of band (callback server); drop it then.
      prompt.signal?.addEventListener('abort', () => {
        if (this.pending === pending) this.pending = undefined
        reject(new Error('Prompt cancelled'))
      })
    })
  }

  answer(promptId: string, value: string): void {
    const pending = this.pending
    if (!pending || pending.id !== promptId) throw new ConflictError('This question is no longer pending')
    this.pending = undefined
    pending.resolve(value)
  }

  cancel(): void {
    if (this.status !== 'running') return
    this.status = 'cancelled'
    this.controller.abort()
    this.pending?.reject(new Error('Login cancelled'))
    this.pending = undefined
  }

  state(): AiLoginState {
    const prompt = this.pending?.prompt
    const p = this.openRouterCode && prompt?.type === 'manual_code'
      ? { type: 'secret' as const, message: 'Paste the code OpenRouter shows after you sign in' }
      : prompt
    return {
      id: this.id,
      providerId: this.providerId,
      type: this.type,
      status: this.status,
      events: this.events,
      error: this.error,
      prompt:
        p && this.pending
          ? {
              id: this.pending.id,
              type: p.type,
              message: p.message,
              placeholder: 'placeholder' in p ? p.placeholder : undefined,
              options: p.type === 'select' ? p.options.map(o => ({ ...o })) : undefined,
            }
          : null,
    }
  }
}

/**
 * Instance-wide AI configuration: providers and their (shared, admin-managed)
 * credentials, the default model, and which models each person may use.
 * People pick their own model and thinking level in the editor.
 */
export class AiService {
  private readonly db: Db
  readonly models: MutableModels
  /** The embedded SDK remains available for offline installations and recovery. */
  runtime?: PiProcess
  get backend() { return this.runtime ?? this.models }
  private readonly credentials: CredentialStore
  private settings: AiSettings = AiSettings.parse({})
  private readonly logins = new Map<string, LoginSession>()
  /** Circuit breakers for the shared credentials, per provider. */
  readonly health = new ProviderHealth()
  readonly web: WebSearch

  constructor(db: Db, credentials: CredentialStore, webDeps?: WebDeps) {
    this.db = db
    this.credentials = credentials
    this.models = createModels({ credentials })
    for (const provider of builtinProviders()) this.models.setProvider(provider)
    this.web = new WebSearch(service => this.webKey(service), webDeps)
  }

  async init(): Promise<void> {
    const [row] = await this.db.select().from(appSettings).where(eq(appSettings.key, SETTINGS_KEY))
    const raw = (row?.value ?? {}) as Record<string, unknown>
    const parsed = AiSettings.safeParse(raw)
    this.settings = parsed.success ? withServices(parsed.data) : AiSettings.parse({})
    this.applyCustomProviders([], this.settings.customProviders)
  }

  getSettings(): AiSettings {
    return this.settings
  }

  async updateSettings(patch: AiSettingsPatch): Promise<AiSettings> {
    const { customKey, ...settings } = patch
    const next = withServices(AiSettings.parse({ ...this.settings, ...settings }))
    const ids = new Set<string>()
    for (const p of next.customProviders) {
      if (ids.has(p.id)) throw new BadRequestError(`Duplicate provider id ${p.id}`)
      if (this.backend.getProvider(p.id) && !this.settings.customProviders.some(c => c.id === p.id)) {
        throw new BadRequestError(`${p.id} is already a provider`)
      }
      ids.add(p.id)
    }
    if (customKey && (!settings.customProviders || !ids.has(customKey.providerId))) throw new BadRequestError('Unknown endpoint')
    for (const ref of [next.auto.judge, next.auto.light, next.auto.strong]) {
      if (!ref) continue
      const provider = next.customProviders.find(p => p.id === ref.provider)
      const known = provider ? provider.models.some(m => m.id === ref.id)
        : !this.settings.customProviders.some(p => p.id === ref.provider) && this.backend.getModel(ref.provider, ref.id)
      if (!known) throw new BadRequestError(`Unknown model ${ref.provider}/${ref.id}`)
    }
    for (const id of next.web.nativeOff) if (!NATIVE_SEARCH[id]) throw new BadRequestError(`${id} has no web search ColTex can use`)
    // Never reuse a credential for a new destination, even when an ID is recycled.
    for (const old of this.settings.customProviders) {
      const provider = next.customProviders.find(p => p.id === old.id)
      if (!provider || provider.baseUrl !== old.baseUrl) {
        for (const login of this.logins.values()) if (login.providerId === old.id) login.cancel()
        await this.credentials.delete(old.id)
      }
    }
    for (const provider of next.customProviders) {
      if (!this.settings.customProviders.some(p => p.id === provider.id)) await this.credentials.delete(provider.id)
    }
    await this.db
      .insert(appSettings)
      .values({ key: SETTINGS_KEY, value: next })
      .onConflictDoUpdate({ target: appSettings.key, set: { value: next, updatedAt: new Date() } })
    this.applyCustomProviders(this.settings.customProviders, next.customProviders)
    this.settings = next
    await this.runtime?.configure(next.customProviders)
    if (customKey) {
      const { providerId, key } = customKey
      if (key === null) await this.credentials.delete(providerId)
      else await this.credentials.modify(providerId, async () => ({ type: 'api_key', key }))
      this.health.reset(providerId)
    }
    return next
  }

  private applyCustomProviders(previous: CustomAiProvider[], next: CustomAiProvider[]): void {
    for (const p of previous) if (!next.some(n => n.id === p.id)) this.models.deleteProvider(p.id)
    for (const p of next) this.models.setProvider(customProvider(p))
  }

  async adminState(): Promise<AiAdminState> {
    // Lists metadata only; nothing is decrypted here.
    const stored = new Set((await this.credentials.list()).map(c => c.providerId))
    const custom = new Set(this.settings.customProviders.map(p => p.id))
    const providers = await Promise.all(
      this.backend.getProviders().map(async (p): Promise<AiProviderStatus> => {
        const check = await this.backend.checkAuth(p.id).catch(() => undefined)
        return {
          id: p.id,
          name: p.name,
          custom: custom.has(p.id),
          apiKey: p.auth.apiKey?.login ? p.auth.apiKey.name : null,
          oauth: p.auth.oauth ? { name: p.auth.oauth.name, subscription: !!p.auth.oauth.isSubscription } : null,
          configured: check ? { type: check.type, source: check.source } : null,
          stored: stored.has(p.id),
          modelCount: p.getModels().length,
          health: this.health.snapshot(p.id),
        }
      }),
    )
    const keys = new Set((await this.credentials.list()).map(c => c.providerId))
    return {
      settings: this.settings,
      providers,
      web: {
        keys: (['deepseek', 'tavily', 'exa', 'brave'] as const).filter(s => keys.has(webKeyId(s))),
        deepseekConnected: !!providers.find(p => p.id === 'deepseek')?.configured,
        native: providers.filter(p => p.configured && NATIVE_SEARCH[p.id]).map(p => p.id),
      },
    }
  }

  // ---- Web search -----------------------------------------------------------

  /** The search service's key: its own, or for DeepSeek the connected DeepSeek provider's. */
  private async webKey(service: WebSearchService): Promise<string | undefined> {
    const stored = await this.credentials.read(webKeyId(service))
    if (stored?.type === 'api_key' && stored.key) return stored.key
    if (service === 'deepseek') return this.runtime ? this.runtime.apiKey('deepseek').catch(() => undefined)
      : (await this.models.getAuth('deepseek').catch(() => undefined))?.auth.apiKey
    return undefined
  }

  async setWebKey(service: WebSearchService, key: string): Promise<void> {
    await this.credentials.modify(webKeyId(service), async () => ({ type: 'api_key', key }))
  }

  async deleteWebKey(service: WebSearchService): Promise<void> {
    await this.credentials.delete(webKeyId(service))
  }

  /**
   * What the agent may do on the web with this model: its own search when it
   * has one, else the search service when one is set up, else nothing (the
   * agent then never reads pages either, so permissions keep their meaning).
   */
  async webAccess(model: { provider: string; api: string }): Promise<WebAccess> {
    const { search, nativeOff } = this.settings.web
    const own = nativeSearchFits(model) && !nativeOff.includes(model.provider)
    const service = !own && search && (await this.webKey(search)) ? search : null
    return own || service ? { search: service, native: own, read: true } : NO_WEB
  }

  /** A search for the admin page, with the service in use or another connected one. */
  async testWebSearch(which?: WebSearchService): Promise<WebSearchTestResult> {
    const service = which ?? this.settings.web.search
    if (!service) throw new BadRequestError('Choose a search service first')
    const started = Date.now()
    try {
      const results = await this.web.search(service, 'LaTeX')
      const top = results[0]
      return { ok: true, message: top ? `${top.title} (${top.url})` : `${SERVICE_NAMES[service]} found nothing`, results: results.length, ms: Date.now() - started }
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err), results: 0, ms: Date.now() - started }
    }
  }

  /** Models of providers that are configured, for the admin's model picker. */
  async availableModels(): Promise<AiModelInfo[]> {
    const models = await this.backend.getAvailable()
    return models.map(modelInfo)
  }

  // ---- Access and choices ---------------------------------------------------

  private async groupPolicy(userId: string): Promise<AiAccessPolicy | null> {
    const [row] = await this.db
      .select({ policy: aiGroups.policy })
      .from(aiUserGroups)
      .innerJoin(aiGroups, eq(aiGroups.id, aiUserGroups.groupId))
      .where(eq(aiUserGroups.userId, userId))
    const parsed = row && AiAccessPolicy.safeParse(row.policy)
    return parsed?.success ? parsed.data : null
  }

  /** A person's own settings (null where their group's apply). */
  async userCustom(userId: string): Promise<AiUserCustom> {
    const [row] = await this.db.select().from(aiUserSettings).where(eq(aiUserSettings.userId, userId))
    const policy = row?.policy == null ? null : AiAccessPolicy.safeParse(row.policy)
    const limits = row?.limits == null ? null : AiUsageLimits.safeParse(row.limits)
    return { policy: policy?.success ? policy.data : null, limits: limits?.success ? limits.data : null }
  }

  /** Set (or with both null, clear) a person's own model access and usage limit. */
  async setUserCustom(userId: string, custom: AiUserCustom): Promise<void> {
    const [exists] = await this.db.select({ id: user.id }).from(user).where(eq(user.id, userId))
    if (!exists) throw new NotFoundError('User not found')
    if (!custom.policy && !custom.limits) {
      await this.db.delete(aiUserSettings).where(eq(aiUserSettings.userId, userId))
      return
    }
    const values = { policy: custom.policy, limits: custom.limits, updatedAt: new Date() }
    await this.db.insert(aiUserSettings).values({ userId, ...values }).onConflictDoUpdate({ target: aiUserSettings.userId, set: values })
  }

  /**
   * Admins may use every model; everyone else their own access if the admin
   * set one, else what their AI group allows, and nothing without either.
   */
  async policyFor(u: SessionUser): Promise<AiAccessPolicy> {
    if (u.role === 'admin') return { mode: 'all', providers: [], models: [] }
    return (await this.userCustom(u.id)).policy ?? (await this.groupPolicy(u.id)) ?? { mode: 'none', providers: [], models: [] }
  }

  /** Models of configured providers that this person may use. */
  async allowedModels(u: SessionUser): Promise<Model<Api>[]> {
    const policy = await this.policyFor(u)
    if (policy.mode === 'none') return []
    return (await this.backend.getAvailable()).filter(m => policyAllows(policy, m))
  }

  private async savedPreference(userId: string): Promise<AiPreference | undefined> {
    const [row] = await this.db.select().from(aiPreferences).where(eq(aiPreferences.userId, userId))
    const level = row && ThinkingLevel.safeParse(row.thinkingLevel)
    return row && level?.success ? { model: { provider: row.provider, id: row.model }, thinkingLevel: level.data, auto: row.auto } : undefined
  }

  /**
   * The model and thinking level for a message when not on Auto. An explicit
   * pick must be allowed; a saved one that no longer is (or none) falls back
   * to Auto's strong, then light model, then the first allowed model.
   * Thinking is clamped to what the model supports.
   */
  async resolveChoice(u: SessionUser, pick?: AiPreference, allowed?: Model<Api>[]): Promise<AiChoice | undefined> {
    const models = allowed ?? (await this.allowedModels(u))
    const find = (ref: AiModelRef | null | undefined) => (ref ? models.find(m => sameModel(ref, m)) : undefined)
    if (pick && !find(pick.model)) throw new ForbiddenError(`You can't use ${pick.model.provider}/${pick.model.id}`)
    const preference = pick ?? (await this.savedPreference(u.id))
    const model = find(preference?.model) ?? find(this.settings.auto.strong) ?? find(this.settings.auto.light) ?? models[0]
    if (!model) return undefined
    const saved = preference && sameModel(preference.model, model) ? preference.thinkingLevel : undefined
    return { model, thinkingLevel: thinkingFor(model, saved ?? (model as ChatModel).defaultThinking ?? preference?.thinkingLevel ?? DEFAULT_THINKING) }
  }

  async setPreference(u: SessionUser, pick: AiPreference): Promise<AiStatus> {
    const choice = await this.resolveChoice(u, pick)
    if (!choice) throw new ForbiddenError('No AI model is available to you')
    if (pick.auto && !(await this.autoModels(u)).available) throw new ForbiddenError('Auto model choice is not available to you')
    const values = {
      provider: choice.model.provider,
      model: choice.model.id,
      thinkingLevel: choice.thinkingLevel,
      auto: pick.auto,
      updatedAt: new Date(),
    }
    await this.db
      .insert(aiPreferences)
      .values({ userId: u.id, ...values })
      .onConflictDoUpdate({ target: aiPreferences.userId, set: values })
    return this.statusFor(u)
  }

  /** What AI agents may change for this person (AiPermission); manual until they choose. */
  async permission(userId: string): Promise<AiPermission> {
    const [row] = await this.db.select({ permission: aiPermissions.permission }).from(aiPermissions).where(eq(aiPermissions.userId, userId))
    return row?.permission ?? 'manual'
  }

  async setPermission(userId: string, permission: AiPermission): Promise<AiPermission> {
    await this.db
      .insert(aiPermissions)
      .values({ userId, permission })
      .onConflictDoUpdate({ target: aiPermissions.userId, set: { permission, updatedAt: new Date() } })
    return permission
  }

  async statusFor(u: SessionUser): Promise<AiStatus> {
    const off = { available: false, model: null, thinkingLevel: 'off' as const, models: [], auto: { available: false, on: false, light: null, strong: null }, web: false }
    const policy = await this.policyFor(u)
    if (policy.mode === 'none') return { ...off, reason: "You don't have access to the AI agent" }
    const allowed = await this.allowedModels(u)
    const choice = await this.resolveChoice(u, undefined, allowed)
    if (!choice) {
      const connected = (await this.backend.getAvailable()).length > 0
      return { ...off, reason: connected ? 'No AI model is available to you' : 'No AI provider is connected yet' }
    }
    const auto = await this.autoModels(u, allowed)
    // Auto is the default: people are on it until they pick a model.
    const saved = await this.savedPreference(u.id)
    const on = auto.available && (saved ? saved.auto : true)
    return {
      available: true,
      model: modelInfo(choice.model),
      thinkingLevel: choice.thinkingLevel,
      models: allowed.map(modelInfo),
      auto: { available: auto.available, on, light: auto.light ? modelInfo(auto.light.model) : null, strong: auto.strong ? modelInfo(auto.strong.model) : null },
      // With Auto either model may answer.
      web: (await Promise.all((on ? [auto.light?.model, auto.strong?.model] : [choice.model]).map(m => m && this.webAccess(m)))).some(w => w?.read),
    }
  }

  // ---- Auto routing and failing providers -------------------------------------

  /**
   * Auto routing for this person: all three models configured and connected,
   * and the person may use the light and the strong one (the judge only
   * classifies; its answer is never shown).
   */
  private async autoModels(u: SessionUser, allowed?: Model<Api>[]) {
    const models = allowed ?? (await this.allowedModels(u))
    const find = (role: keyof AiAutoRouting, list: readonly Model<Api>[]): AiChoice | undefined => {
      const ref = this.settings.auto[role]
      if (!ref) return undefined
      const model = list.find(m => sameModel(ref, m))
      const thinkingLevel = model && autoLevel(role, model, ref.thinkingLevel)
      return model && thinkingLevel ? { model, thinkingLevel } : undefined
    }
    const available = await this.backend.getAvailable()
    const picked = { judge: find('judge', available), light: find('light', models), strong: find('strong', models) }
    return { ...picked, available: !!(picked.judge && picked.light && picked.strong) }
  }

  /** One classification attempt. A timeout defaults to Strong, a user stop ends the turn. */
  private async classify({ model, thinkingLevel }: AiChoice, input: RoutingInput, previous: Tier | undefined,
    record: (usage: Usage) => void, signal: AbortSignal): Promise<string> {
    if (this.health.unavailable(model)) return ''
    const timeout = AbortSignal.timeout(JUDGE_TIMEOUT_MS)
    try {
      const res = await this.backend.completeSimple(
        model,
        { messages: [{ role: 'user', content: judgePrompt(input.text, input.context, previous), timestamp: Date.now() }] },
        { signal: AbortSignal.any([signal, timeout]), maxRetries: 0, reasoning: thinkingLevel === 'off' ? undefined : thinkingLevel },
      )
      record(res.usage)
      signal.throwIfAborted()
      if (timeout.aborted || res.stopReason === 'error' || res.stopReason === 'aborted') {
        this.health.outcome(model, 'error', timeout.aborted ? 'Judge timeout' : res.errorMessage)
        return ''
      }
      this.health.outcome(model, 'ok')
      return res.content.flatMap(b => (b.type === 'text' ? [b.text] : [])).join('')
    } catch (err) {
      signal.throwIfAborted()
      this.health.outcome(model, 'error', timeout.aborted ? 'Judge timeout' : String(err))
      return ''
    }
  }

  async planMessage(
    u: SessionUser,
    pick: AiPreference | undefined,
    input: RoutingInput,
    previous: Tier | undefined,
    record: (model: Model<Api>, usage: Usage) => void,
    signal: AbortSignal,
  ): Promise<MessagePlan | undefined> {
    const allowance = await this.allowanceFor(u)
    if (allowance?.exceeded) {
      throw new ForbiddenError(`You have reached your AI usage limit for this ${allowance.period}. It resets on ${allowance.resetsAt.slice(0, 10)}.`)
    }
    const allowed = await this.allowedModels(u)
    const preference = pick ?? (await this.savedPreference(u.id))
    const auto = (!preference || preference.auto) && await this.autoModels(u, allowed)
    if (!auto || !auto.judge || !auto.light || !auto.strong) {
      // An explicit Auto request must not spill into the rest of the catalog.
      if (preference?.auto) throw new ForbiddenError('Auto model choice is not available to you')
      return this.resolveChoice(u, pick, allowed)
    }
    signal.throwIfAborted()
    const judge = auto.judge
    const reply = await this.classify(judge, input, previous, usage => record(judge.model, usage), signal)
    const tier = parseTier(reply) ?? 'strong'
    const required = requiredTools(input, reply)
    const fits = async ({ model }: AiChoice) => {
      if (this.health.unavailable(model, input.kind !== 'compact')) return false
      if (model.maxTokens && model.contextWindow && input.tokens >= model.contextWindow) return false
      if (required.vision && !model.input.includes('image')) return false
      if (required.web && !(await this.webAccess(model)).read) return false
      return true
    }

    // The judge is never an extra answer model. A Strong task cannot be
    // downgraded, even when an unrelated provider is healthy.
    const { light, strong } = auto
    if (tier === 'strong' || !(await fits(light))) {
      if (!(await fits(strong))) {
        throw new BadRequestError('No available Auto model fits this task. Check model availability, PDF or web support and context length.')
      }
      return { ...strong, tier: 'strong' }
    }
    if (sameModel(light.model, strong.model) || !(await fits(strong))) return { ...light, tier }
    const alternate = async (scope: FailureScope): Promise<MessagePlan | undefined> => {
      if (scope === 'request' || scope === 'billing') return
      if (scope === 'provider' && light.model.provider === strong.model.provider) return
      signal.throwIfAborted()
      const current = (await this.autoModels(u)).strong
      if (!current || !sameModel(strong.model, current.model) || !(await fits(current))) return
      signal.throwIfAborted()
      return { ...current, tier: 'strong' }
    }
    return { ...light, tier, alternate }
  }

  // ---- AI groups ----------------------------------------------------------

  async listGroups(): Promise<AiGroup[]> {
    const members = this.db
      .select({ groupId: aiUserGroups.groupId, n: count().as('n') })
      .from(aiUserGroups)
      .groupBy(aiUserGroups.groupId)
      .as('members')
    const rows = await this.db
      .select({ id: aiGroups.id, name: aiGroups.name, policy: aiGroups.policy, limits: aiGroups.limits, members: members.n })
      .from(aiGroups)
      .leftJoin(members, eq(members.groupId, aiGroups.id))
      .orderBy(asc(aiGroups.name))
    return rows.flatMap(r => {
      const policy = AiAccessPolicy.safeParse(r.policy)
      const limits = AiUsageLimits.safeParse(r.limits)
      return policy.success ? [{ id: r.id, name: r.name, policy: policy.data, limits: limits.success ? limits.data : NO_AI_LIMITS, members: r.members ?? 0 }] : []
    })
  }

  private async group(id: string): Promise<AiGroup> {
    const found = (await this.listGroups()).find(g => g.id === id)
    if (!found) throw new NotFoundError('AI group not found')
    return found
  }

  async createGroup(body: AiGroupBody): Promise<AiGroup> {
    const id = crypto.randomUUID()
    await this.db.insert(aiGroups).values({ id, name: body.name, policy: body.policy, limits: body.limits })
    return this.group(id)
  }

  async updateGroup(id: string, body: AiGroupBody): Promise<AiGroup> {
    const updated = await this.db.update(aiGroups).set({ name: body.name, policy: body.policy, limits: body.limits, updatedAt: new Date() }).where(eq(aiGroups.id, id)).returning()
    if (!updated.length) throw new NotFoundError('AI group not found')
    return this.group(id)
  }

  /** Its members are left without a group (so without AI) until an admin moves them. */
  async deleteGroup(id: string): Promise<void> {
    const deleted = await this.db.delete(aiGroups).where(eq(aiGroups.id, id)).returning()
    if (!deleted.length) throw new NotFoundError('AI group not found')
  }

  /**
   * What this person has used of their limits in the current period (their
   * own if the admin set one, else their group's); null without limits
   * (admins have none).
   */
  async allowanceFor(u: SessionUser, now = new Date()): Promise<AiAllowance | null> {
    if (u.role === 'admin') return null
    let limits = (await this.userCustom(u.id)).limits ?? undefined
    if (!limits) {
      const [row] = await this.db
        .select({ limits: aiGroups.limits })
        .from(aiUserGroups)
        .innerJoin(aiGroups, eq(aiGroups.id, aiUserGroups.groupId))
        .where(eq(aiUserGroups.userId, u.id))
      const parsed = row && AiUsageLimits.safeParse(row.limits)
      limits = parsed?.success ? parsed.data : undefined
    }
    if (!limits || (limits.tokens === null && limits.cost === null)) return null
    const { start, end } = usagePeriod(limits.period, now)
    const [used] = await this.db
      .select({
        tokens: sql<number>`coalesce(sum(${aiUsage.inputTokens} + ${aiUsage.cacheReadTokens} + ${aiUsage.cacheWriteTokens} + ${aiUsage.outputTokens}), 0)::float8`,
        cost: sql<number>`coalesce(sum(${aiUsage.cost}), 0)::float8`,
      })
      .from(aiUsage)
      .where(and(eq(aiUsage.userId, u.id), gte(aiUsage.createdAt, start)))
    const usedTokens = used?.tokens ?? 0
    const usedCost = used?.cost ?? 0
    return {
      period: limits.period,
      tokens: limits.tokens,
      cost: limits.cost,
      usedTokens,
      usedCost,
      resetsAt: end.toISOString(),
      exceeded: (limits.tokens !== null && usedTokens >= limits.tokens) || (limits.cost !== null && usedCost >= limits.cost),
    }
  }

  /** Put someone in a group, or with null in none. */
  async setUserGroup(userId: string, groupId: string | null): Promise<void> {
    const [exists] = await this.db.select({ id: user.id }).from(user).where(eq(user.id, userId))
    if (!exists) throw new NotFoundError('User not found')
    if (!groupId) {
      await this.db.delete(aiUserGroups).where(eq(aiUserGroups.userId, userId))
      return
    }
    await this.group(groupId)
    await this.db.insert(aiUserGroups).values({ userId, groupId }).onConflictDoUpdate({ target: aiUserGroups.userId, set: { groupId } })
  }

  // ---- Provider logins ----------------------------------------------------

  private async deviceId(): Promise<string> {
    const [row] = await this.db.select().from(appSettings).where(eq(appSettings.key, DEVICE_ID_KEY))
    if (row && typeof row.value === 'string') return row.value
    const id = crypto.randomUUID()
    await this.db.insert(appSettings).values({ key: DEVICE_ID_KEY, value: id }).onConflictDoNothing()
    const [again] = await this.db.select().from(appSettings).where(eq(appSettings.key, DEVICE_ID_KEY))
    return String(again?.value ?? id)
  }

  async startLogin(providerId: string, type: AuthType): Promise<AiLoginState> {
    const provider = this.backend.getProvider(providerId)
    if (!provider) throw new NotFoundError(`Unknown provider ${providerId}`)
    if (type === 'oauth' && !provider.auth.oauth) throw new BadRequestError(`${provider.name} has no sign-in`)
    if (type === 'api_key' && !provider.auth.apiKey?.login) throw new BadRequestError(`${provider.name} takes no API key`)
    this.pruneLogins()
    for (const s of this.logins.values()) if (s.providerId === providerId) s.cancel()

    const session = new LoginSession(providerId, type)
    this.logins.set(session.id, session)
    const deviceId = await this.deviceId()
    void this.backend
      .login(
        providerId,
        type,
        {
          signal: session.controller.signal,
          prompt: p => session.prompt(p),
          notify: e => session.notify(e),
        },
        { agentName: 'ColTex', getDeviceId: () => deviceId },
      )
      .then(
        () => {
          if (session.status === 'running') session.status = 'done'
          // New credentials: give the provider a clean slate.
          this.health.reset(providerId)
        },
        (err: unknown) => {
          if (session.status !== 'running') return
          session.status = 'error'
          session.error = err instanceof Error ? err.message : String(err)
        },
      )
    // Give fast flows (an immediate prompt or URL) a moment so the first response is useful.
    await new Promise(r => setTimeout(r, 50))
    return session.state()
  }

  private login(id: string): LoginSession {
    const session = this.logins.get(id)
    if (!session) throw new NotFoundError('Login not found')
    return session
  }

  loginState(id: string): AiLoginState {
    return this.login(id).state()
  }

  async answerLogin(id: string, promptId: string, value: string): Promise<AiLoginState> {
    this.login(id).answer(promptId, value)
    await new Promise(r => setTimeout(r, 50))
    return this.login(id).state()
  }

  cancelLogin(id: string): AiLoginState {
    const session = this.login(id)
    session.cancel()
    return session.state()
  }

  pruneLogins(): void {
    for (const [id, s] of this.logins) {
      if (Date.now() - s.startedAt > LOGIN_TTL_MS) {
        s.cancel()
        this.logins.delete(id)
      }
    }
  }

  async logout(providerId: string): Promise<void> {
    if (!this.backend.getProvider(providerId)) throw new NotFoundError(`Unknown provider ${providerId}`)
    await this.backend.logout(providerId)
    this.health.reset(providerId)
  }

  /** Only the system admin can trigger a probe. Do not feed it into the
   * circuit breaker, which tracks actual model requests. */
  async checkProvider(id: string): Promise<AiProviderCheck> {
    const runtime = this.runtime
    const settings = this.settings
    const backend = runtime ?? this.models
    const provider = backend.getProvider(id)
    if (!provider) throw new NotFoundError(`Unknown provider ${id}`)
    const auth = await backend.checkAuth(id)
    if (!auth) return { status: 'denied' }
    const custom = settings.customProviders.find(p => p.id === id)
    const probe = providerProbe(id, auth.type, custom?.baseUrl, 'models' in provider ? provider.models : provider.getModels())
    if (!probe) return { status: 'unsupported' }
    try {
      const key = auth.source === 'no key' ? undefined : runtime
        ? await runtime.apiKey(id)
        : (await this.models.getAuth(id))?.auth.apiKey
      if (!key && auth.source !== 'no key') return { status: 'denied' }
      // An edited endpoint must never receive a previous endpoint's key.
      if (settings !== this.settings || runtime !== this.runtime) return { status: 'failed' }
      return await runProbe(probe, key)
    } catch {
      return { status: 'failed' }
    }
  }

  // ---- Usage --------------------------------------------------------------

  async recordUsage(entry: { userId: string; projectId: string | null; provider: string; model: string; usage: Usage }): Promise<void> {
    const { usage } = entry
    await this.db.insert(aiUsage).values({
      userId: entry.userId,
      projectId: entry.projectId,
      provider: entry.provider,
      model: entry.model,
      inputTokens: usage.input,
      outputTokens: usage.output,
      cacheReadTokens: usage.cacheRead,
      cacheWriteTokens: usage.cacheWrite,
      cost: usage.cost.total,
    })
  }

  /** Totals, a day-by-day series and a per-model breakdown, for everyone or one person. */
  async usageReport(days: number, userId?: string): Promise<AiUsageReport> {
    const now = Date.now()
    const since = new Date(now - days * 86_400_000)
    const where = and(gte(aiUsage.createdAt, since), userId ? eq(aiUsage.userId, userId) : undefined)
    const input = sql<number>`coalesce(sum(${aiUsage.inputTokens} + ${aiUsage.cacheReadTokens} + ${aiUsage.cacheWriteTokens}), 0)::float8`
    const output = sql<number>`coalesce(sum(${aiUsage.outputTokens}), 0)::float8`
    const cost = sql<number>`coalesce(sum(${aiUsage.cost}), 0)::float8`
    const requests = sql<number>`count(*)::int`
    const [dayRows, byModel] = await Promise.all([
      this.db
        .select({ date: sql<string>`to_char(date_trunc('day', ${aiUsage.createdAt}), 'YYYY-MM-DD')`, requests, input, output, cost })
        .from(aiUsage)
        .where(where)
        .groupBy(sql`1`),
      this.db
        .select({ provider: aiUsage.provider, model: aiUsage.model, requests, inputTokens: input, outputTokens: output, cost })
        .from(aiUsage)
        .where(where)
        .groupBy(aiUsage.provider, aiUsage.model)
        .orderBy(desc(requests)),
    ])
    // A continuous series: days without requests are zero.
    const byDate = new Map(dayRows.map(d => [d.date, d]))
    const byDay = Array.from({ length: days }, (_, i) => {
      const date = new Date(now - (days - 1 - i) * 86_400_000).toISOString().slice(0, 10)
      const d = byDate.get(date)
      return { date, requests: d?.requests ?? 0, tokens: d ? d.input + d.output : 0, cost: d?.cost ?? 0 }
    })
    const totals = byModel.reduce(
      (t, m) => ({ requests: t.requests + m.requests, inputTokens: t.inputTokens + m.inputTokens, outputTokens: t.outputTokens + m.outputTokens, cost: t.cost + m.cost }),
      { requests: 0, inputTokens: 0, outputTokens: 0, cost: 0 },
    )
    return { days, totals, byDay, byModel }
  }

  /** Everyone, with their usage over the last `days` days and their own access rule, if any. */
  async userRows(days: number): Promise<AiUserRow[]> {
    const since = new Date(Date.now() - days * 86_400_000)
    const usage = this.db
      .select({
        userId: aiUsage.userId,
        requests: sql<number>`count(*)::int`.as('requests'),
        inputTokens: sql<number>`sum(${aiUsage.inputTokens} + ${aiUsage.cacheReadTokens} + ${aiUsage.cacheWriteTokens})::float8`.as('input_tokens'),
        outputTokens: sql<number>`sum(${aiUsage.outputTokens})::float8`.as('output_tokens'),
        cost: sql<number>`sum(${aiUsage.cost})::float8`.as('cost'),
        lastUsedAt: sql<Date>`max(${aiUsage.createdAt})`.as('last_used_at'),
      })
      .from(aiUsage)
      .where(gte(aiUsage.createdAt, since))
      .groupBy(aiUsage.userId)
      .as('usage')
    const rows = await this.db
      .select({
        userId: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        banned: user.banned,
        requests: usage.requests,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        cost: usage.cost,
        lastUsedAt: usage.lastUsedAt,
        groupId: aiUserGroups.groupId,
        customPolicy: aiUserSettings.policy,
        customLimits: aiUserSettings.limits,
      })
      .from(user)
      .leftJoin(usage, eq(usage.userId, user.id))
      .leftJoin(aiUserGroups, eq(aiUserGroups.userId, user.id))
      .leftJoin(aiUserSettings, eq(aiUserSettings.userId, user.id))
      .orderBy(desc(sql`coalesce(${usage.requests}, 0)`), user.name)
    return rows.map(r => {
      return {
        userId: r.userId,
        name: r.name,
        email: r.email,
        role: r.role ?? null,
        banned: !!r.banned,
        requests: r.requests ?? 0,
        inputTokens: r.inputTokens ?? 0,
        outputTokens: r.outputTokens ?? 0,
        cost: r.cost ?? 0,
        lastUsedAt: r.lastUsedAt ? new Date(r.lastUsedAt).toISOString() : null,
        groupId: r.groupId ?? null,
        custom: {
          policy: r.customPolicy == null ? null : (AiAccessPolicy.safeParse(r.customPolicy).data ?? null),
          limits: r.customLimits == null ? null : (AiUsageLimits.safeParse(r.customLimits).data ?? null),
        },
      }
    })
  }
}

/** The calendar day, week (from Monday) or month containing `now`, in the server's time zone. */
export function usagePeriod(period: AiUsageLimits['period'], now: Date): { start: Date; end: Date } {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (period === 'week') start.setDate(start.getDate() - ((start.getDay() + 6) % 7))
  if (period === 'month') start.setDate(1)
  const end = new Date(start)
  if (period === 'day') end.setDate(end.getDate() + 1)
  else if (period === 'week') end.setDate(end.getDate() + 7)
  else end.setMonth(end.getMonth() + 1)
  return { start, end }
}
