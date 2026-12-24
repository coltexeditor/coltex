import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { MAX_AI_QUOTES, MAX_AI_QUOTE_CHARS, type AiQuote } from '@coltex/shared'
import type { AiApplyBody, AiMessageBody, AiPreference, AiSaveProposedSkill, AiStatus, AiStreamEvent, CompileResult, ThinkingLevel } from '@coltex/shared'
import { toast } from 'sonner'
import { api } from './api.ts'
import { openEventStream } from './event-stream.ts'
import { applyAiEvents, createEventBatcher, type ChatState } from './ai-stream.ts'
import { getLocale, t, tk } from './i18n.ts'

// cmdk defaults to subsequence matching. A model search should match a contiguous substring.
export function modelFilter(value: string, query: string) {
  return value.toLowerCase().includes(query.trim().toLowerCase()) ? 1 : 0
}

export function thinkingLabel(level: ThinkingLevel, levels?: ThinkingLevel[]) {
  return level === 'medium' && levels?.length === 2 && levels.includes('off') ? t('On') : t(THINKING_LABEL[level])
}

const THINKING_LABEL: Record<ThinkingLevel, string> = {
  off: tk('Off'),
  minimal: tk('Minimal'),
  low: tk('Low'),
  medium: tk('Medium'),
  high: tk('High'),
  xhigh: tk('Extra high'),
  max: tk('Max'),
}

/**
 * Whether the assistant is set up for the current user (refreshed on
 * focus), the models they may use, and their pick. `choose` changes the pick
 * at once and saves it for next time.
 */
export function useAiStatus() {
  const [status, setStatus] = useState<AiStatus>()
  const version = useRef(0)
  useEffect(() => {
    const refresh = () => {
      const request = ++version.current
      api.aiStatus().then(
        s => { if (request === version.current) setStatus(s) },
        () => {
          if (request === version.current) setStatus(prev => prev ?? { available: false, model: null, thinkingLevel: 'off', models: [], auto: { available: false, on: false, light: null, strong: null }, web: false })
        },
      )
    }
    refresh()
    window.addEventListener('focus', refresh)
    return () => {
      version.current++
      window.removeEventListener('focus', refresh)
    }
  }, [])
  const choose = useCallback((pick: AiPreference) => {
    const request = ++version.current
    setStatus(prev => {
      const model = prev?.models.find(m => m.provider === pick.model.provider && m.id === pick.model.id)
      if (!prev || !model) return prev
      const thinkingLevel = model.thinkingLevels.includes(pick.thinkingLevel) ? pick.thinkingLevel : (model.thinkingLevels.at(-1) ?? 'off')
      return { ...prev, model, thinkingLevel, auto: { ...prev.auto, on: pick.auto && prev.auto.available } }
    })
    api.aiSetPreference(pick).then(s => { if (request === version.current) setStatus(s) }, e => toast.error((e as Error).message))
  }, [])
  return { status, choose }
}

const availability = new Map<string, Promise<boolean>>()

/**
 * Whether this person has the AI agent: pages about it, such as the skills,
 * show only then. Asked again whenever `refresh` changes (the settings
 * sidebar passes the route), so connecting a provider shows them without a
 * reload; requests made at the same time share one.
 */
export function useAiAvailable(userId: string, refresh?: unknown): boolean | undefined {
  const [available, setAvailable] = useState<boolean>()
  useEffect(() => {
    let request = availability.get(userId)
    if (!request) {
      request = api.aiStatus().then(s => s.available, () => false)
      availability.set(userId, request)
      const settled = request
      void settled.finally(() => availability.get(userId) === settled && availability.delete(userId))
    }
    let live = true
    void request.then(a => live && setAvailable(a))
    return () => {
      live = false
    }
  }, [userId, refresh])
  return available
}

/** The pick to send with a message, so it applies even before saving it has finished. */
export function aiPick(status: AiStatus | undefined): AiPreference | undefined {
  return status?.model
    ? { model: { provider: status.model.provider, id: status.model.id }, thinkingLevel: status.thinkingLevel, auto: status.auto.on }
    : undefined
}

export function quotesFit(items: AiQuote[]) {
  if (items.length <= MAX_AI_QUOTES && items.reduce((n, q) => n + q.text.length, 0) <= MAX_AI_QUOTE_CHARS) return true
  toast.error(`Use up to ${MAX_AI_QUOTES} quotes and ${MAX_AI_QUOTE_CHARS} characters in total.`)
  return false
}

export type AiChatSnapshot = {
  state: ChatState | undefined
  error: string | undefined
  busy: boolean
}

export type AiChatStore = {
  getSnapshot(): AiChatSnapshot
  subscribe(listener: () => void): () => void
}

/** Subscribe to the full session state only inside the component that renders the conversation. */
export function useAiChat(session: AiChatStore): AiChatSnapshot {
  return useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot)
}

/** Subscribe to one derived field, so unrelated streaming text does not re-render the caller. */
export function useAiSessionSelector<T>(session: AiChatStore, select: (snapshot: AiChatSnapshot) => T): T {
  const selectRef = useRef(select)
  selectRef.current = select
  const cache = useRef<{ snapshot: AiChatSnapshot; value: T } | undefined>(undefined)
  const getSelection = useCallback(() => {
    const snapshot = session.getSnapshot()
    const cached = cache.current
    if (cached && cached.snapshot === snapshot) return cached.value
    const value = selectRef.current(snapshot)
    if (cached && Object.is(cached.value, value)) {
      cache.current = { snapshot, value: cached.value }
      return cached.value
    }
    cache.current = { snapshot, value }
    return value
  }, [session.getSnapshot])
  return useSyncExternalStore(session.subscribe, getSelection, getSelection)
}

function useChatStore() {
  const snapshotRef = useRef<AiChatSnapshot>({ state: undefined, error: undefined, busy: false })
  const listeners = useRef(new Set<() => void>())
  const publish = useCallback((patch: Partial<AiChatSnapshot>) => {
    const prev = snapshotRef.current
    const next = { ...prev, ...patch }
    if (next.state === prev.state && next.error === prev.error && next.busy === prev.busy) return
    snapshotRef.current = next
    for (const listener of [...listeners.current]) listener()
  }, [])
  const getSnapshot = useCallback(() => snapshotRef.current, [])
  const subscribe = useCallback((listener: () => void) => {
    listeners.current.add(listener)
    return () => {
      listeners.current.delete(listener)
    }
  }, [])
  const setState = useCallback((next: ChatState | undefined | ((prev: ChatState | undefined) => ChatState | undefined)) => {
    const prev = snapshotRef.current.state
    publish({ state: typeof next === 'function' ? next(prev) : next })
  }, [publish])
  const setError = useCallback((error: string | undefined) => publish({ error }), [publish])
  const setBusy = useCallback((busy: boolean) => publish({ busy }), [publish])
  return { getSnapshot, subscribe, setState, setError, setBusy }
}

/**
 * The user's conversation with the assistant about this project. Updates
 * arrive over server-sent events; the first event is always a full snapshot,
 * so reconnecting (EventSource retries on its own) resynchronises.
 */
export function useAiSession(projectId: string, enabled: boolean, onBuilt?: (compile: CompileResult) => void) {
  const { getSnapshot, subscribe, setState, setError, setBusy } = useChatStore()
  // Bumped after "new chat": the server replaced the session, so resubscribe.
  const [epoch, setEpoch] = useState(0)

  // The draft was applied on its own (auto, full access): its build goes to the PDF viewer.
  const built = useRef(onBuilt)
  built.current = onBuilt

  useEffect(() => {
    if (!enabled) return
    const batcher = createEventBatcher(events => setState(prev => applyAiEvents(prev, events)))
    const stop = openEventStream(api.aiEventsUrl(projectId), data => {
      const event = JSON.parse(data) as AiStreamEvent
      if (event.type === 'built') {
        // Keep earlier streamed output before the build notification runs.
        batcher.flush()
        built.current?.(event.compile)
      } else batcher.push(event)
    })
    return () => {
      stop()
      batcher.dispose()
    }
  }, [projectId, enabled, epoch, setState])

  const guard = useCallback(async <T,>(action: () => Promise<T>): Promise<T | undefined> => {
    setError(undefined)
    setBusy(true)
    try {
      return await action()
    } catch (e) {
      setError((e as Error).message)
      return undefined
    } finally {
      setBusy(false)
    }
  }, [setBusy, setError])

  const send = useCallback((body: AiMessageBody) => guard(() => api.aiSend(projectId, { ...body, language: getLocale() })), [guard, projectId])
  const abort = useCallback(() => guard(() => api.aiAbort(projectId)), [guard, projectId])
  const discard = useCallback(() => guard(() => api.aiDiscard(projectId)), [guard, projectId])
  const reset = useCallback(
    () =>
      guard(async () => {
        setState(await api.aiReset(projectId))
        setEpoch(n => n + 1)
      }),
    [guard, projectId, setState],
  )
  /** Reopen a saved conversation (the server switches the session; resubscribe like a new chat). */
  const open = useCallback(
    (conversation: string) =>
      guard(async () => {
        setState(await api.aiOpenConversation(projectId, conversation))
        setEpoch(n => n + 1)
      }),
    [guard, projectId, setState],
  )
  /** Delete a saved conversation; when it is the open one, the server starts a new one. */
  const remove = useCallback(
    (conversation: string) =>
      guard(async () => {
        await api.aiDeleteConversation(projectId, conversation)
        setEpoch(n => n + 1)
      }),
    [guard, projectId],
  )
  const conversations = useCallback(() => api.aiConversations(projectId), [projectId])
  const rename = useCallback((conversation: string, title: string) => api.aiRenameConversation(projectId, conversation, title), [projectId])
  const compact = useCallback((preference?: AiPreference) => guard(() => api.aiCompact(projectId, preference)), [guard, projectId])
  /** The skills for the "/" menu: the person's and the project's. */
  const skillMenu = useCallback(() => api.skillMenu(), [])
  /** Save a skill the agent drafted (errors go to the caller: the editor dialog shows them). */
  const saveSkill = useCallback((item: string, body: AiSaveProposedSkill) => api.aiSaveProposedSkill(projectId, item, body), [projectId])
  const apply = useCallback((body: AiApplyBody) => guard(() => api.aiApply(projectId, body)), [guard, projectId])
  const undo = useCallback(
    (): Promise<{ message: string; compile: CompileResult } | undefined> => guard(() => api.aiUndo(projectId)),
    [guard, projectId],
  )

  return { getSnapshot, subscribe, send, abort, discard, reset, open, remove, compact, conversations, rename, skillMenu, saveSkill, apply, undo }
}

export type AiSessionHandle = ReturnType<typeof useAiSession>

/**
 * The person's skills chat (Settings → AI skills): the agent that helps
 * write skills. Like `useAiSession`, without a project or a draft.
 */
export function useSkillChat() {
  const { getSnapshot, subscribe, setState, setError, setBusy } = useChatStore()
  const [epoch, setEpoch] = useState(0)

  useEffect(() => {
    const batcher = createEventBatcher(events => setState(prev => applyAiEvents(prev, events)))
    const stop = openEventStream(api.skillChatEventsUrl, data => batcher.push(JSON.parse(data) as AiStreamEvent))
    return () => {
      stop()
      batcher.dispose()
    }
  }, [epoch, setState])

  const guard = useCallback(async <T,>(action: () => Promise<T>): Promise<T | undefined> => {
    setError(undefined)
    setBusy(true)
    try {
      return await action()
    } catch (e) {
      setError((e as Error).message)
      return undefined
    } finally {
      setBusy(false)
    }
  }, [setBusy, setError])

  const send = useCallback((body: AiMessageBody) => guard(() => api.skillChatSend({ ...body, language: getLocale() })), [guard])
  const abort = useCallback(() => guard(() => api.skillChatAbort()), [guard])
  const reset = useCallback(
    () =>
      guard(async () => {
        const next = await api.skillChatReset()
        setState(next)
        setEpoch(n => n + 1)
        return next
      }),
    [guard, setState],
  )
  /** Save a drafted skill (errors go to the caller: a name clash asks whether to replace). */
  const saveSkill = useCallback((item: string, body: AiSaveProposedSkill) => api.skillChatSave(item, body), [])

  return { getSnapshot, subscribe, send, abort, reset, saveSkill }
}
