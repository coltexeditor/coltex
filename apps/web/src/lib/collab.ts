import { localDraft, discardDraft } from './drafts.ts'
import { editing, maintenanceMessage } from './maintenance.ts'
import { t } from './i18n.ts'
import { ProjectRole } from '@coltex/shared'
import { useEffect, useRef, useState } from 'react'
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider'
import { toast } from 'sonner'
import * as Y from 'yjs'
import { changesMap } from '@coltex/review'
import type { SessionUser } from './auth.ts'
import { avatarHue, hueColor } from './avatar-colors.ts'

/** Must match the server (apps/server/src/collab/server.ts). */
const COLLAB_PATH = '/api/collab'
const PROJECT_DOC = '~project'
const ACCESS_CHANGED = 'coltex/access-changed'
const ROLE_PREFIX = 'coltex/role:'
export const TEXT_KEY = 'content'
/** Close reason prefix when the server refuses a reviewer's untracked edit (apps/server/src/collab/server.ts). */
const SUGGESTION_REFUSED = 'coltex/suggestion-refused'

export type CollabUser = { id: string; name: string; color: string; colorLight: string }

/** A person's colour: the one they chose, else a stable one made from their id (y-codemirror uses `color`/`colorLight` for cursors). */
export function userColor(userId: string): string {
  return hueColor(avatarHue(userId))
}

/**
 * The awareness as seen by the editor, without the person's other sessions
 * (another tab, another device): their cursors are the person's own and only
 * confuse them. Everything but `getStates` passes through, so the local cursor
 * still reaches everyone else.
 */
export function withoutOwnSessions<A extends { clientID: number; getStates(): Map<number, Record<string, any>>; getLocalState(): Record<string, any> | null }>(
  awareness: A,
): A {
  return new Proxy(awareness, {
    get(target, prop) {
      if (prop === 'getStates') {
        return () => {
          // Read at call time: the local user is set once the document connects.
          const me = (target.getLocalState()?.user as { id?: string } | undefined)?.id
          const states = new Map(target.getStates())
          if (me) {
            for (const [clientId, state] of states) {
              if (clientId !== target.clientID && (state.user as { id?: string } | undefined)?.id === me) states.delete(clientId)
            }
          }
          return states
        }
      }
      const value = Reflect.get(target, prop, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}

export function collabUser(user: SessionUser): CollabUser {
  const color = userColor(user.id)
  return { id: user.id, name: user.name, color, colorLight: color.replace(')', ' / 0.18)') }
}

/**
 * One WebSocket per editor page, multiplexing the project doc and the open file.
 * Created inside the effect (not memoised) so StrictMode's mount/unmount/mount
 * never reuses a destroyed socket.
 */
export function useCollabSocket(): HocuspocusProviderWebsocket | undefined {
  const [socket, setSocket] = useState<HocuspocusProviderWebsocket>()
  useEffect(() => {
    const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws'
    const s = new HocuspocusProviderWebsocket({ url: `${scheme}://${window.location.host}${COLLAB_PATH}`, maxDelay: 8000 })
    // Wake the backoff timer on network recovery without replacing the local Y.Doc.
    const online = () => {
      if (s.shouldConnect && s.status === 'disconnected') void s.connect()
    }
    window.addEventListener('online', online)
    setSocket(s)
    return () => {
      window.removeEventListener('online', online)
      s.destroy()
    }
  }, [])
  return socket
}

export type Peer = { clientId: number; user: CollabUser; path?: string }

/**
 * Presence for the whole project (who is here, which file they have open) and
 * change counters the server bumps whenever the file tree or the review data
 * (comments, tracked changes) or the chat changes.
 */
export function useProjectPresence(
  socket: HocuspocusProviderWebsocket | undefined,
  projectId: string,
  me: CollabUser,
  openPath?: string,
) {
  // Separate provider sessions keep late close/awareness frames from a former
  // role or tab from getting routed to its replacement on the same socket.
  const [liveRole, setLiveRole] = useState<ProjectRole>()
  const [generation, setGeneration] = useState(0)
  const [peers, setPeers] = useState<Peer[]>([])
  const [treeVersion, setTreeVersion] = useState(0)
  const [reviewVersion, setReviewVersion] = useState(0)
  const [chatVersion, setChatVersion] = useState(0)
  const [connected, setConnected] = useState(true)
  const [provider, setProvider] = useState<HocuspocusProvider>()

  useEffect(() => {
    if (!socket) return
    const provider = new HocuspocusProvider({
      websocketProvider: socket,
      sessionAwareness: true,
      name: `${projectId}/${PROJECT_DOC}`,
      // Auth uses the session cookie sent with the WebSocket upgrade.
      token: 'cookie',
      onStateless: ({ payload }) => {
        maintenanceMessage(payload)
        if (!payload.startsWith(ROLE_PREFIX)) return
        const role = ProjectRole.safeParse(payload.slice(ROLE_PREFIX.length))
        if (role.success) setLiveRole(role.data)
      },
      onAuthenticationFailed: () => {
        setLiveRole('viewer')
        setConnected(false)
      },
      onClose: ({ event }) => {
        // A logical close does not reconnect the underlying multiplexed socket.
        if (event.reason === ACCESS_CHANGED) {
          setLiveRole('viewer')
          setGeneration(g => g + 1)
        }
      },
    })
    setProvider(provider)
    provider.attach()
    const awareness = provider.awareness!
    const meta = provider.document.getMap('meta')
    const onAwareness = () => {
      const list: Peer[] = []
      awareness.getStates().forEach((state, clientId) => {
        // The person's other sessions aren't "people in this project".
        if (clientId !== awareness.clientID && state.user && state.user.id !== me.id) list.push({ clientId, user: state.user, path: state.path })
      })
      setPeers(list)
    }
    const onMeta = () => {
      setTreeVersion((meta.get('treeVersion') as number | undefined) ?? 0)
      setReviewVersion((meta.get('reviewVersion') as number | undefined) ?? 0)
      setChatVersion((meta.get('chatVersion') as number | undefined) ?? 0)
    }
    const onStatus = ({ status }: { status: string }) => setConnected(status === 'connected')
    awareness.on('change', onAwareness)
    meta.observe(onMeta)
    provider.on('status', onStatus)
    return () => {
      awareness.off('change', onAwareness)
      meta.unobserve(onMeta)
      provider.off('status', onStatus)
      provider.destroy()
    }
  }, [socket, projectId, generation])

  useEffect(() => {
    provider?.awareness?.setLocalState({ user: me, path: openPath })
  }, [provider, me, openPath])

  return { liveRole, peers, treeVersion, reviewVersion, chatVersion, connected }
}

export type CollabDoc = {
  ydoc: Y.Doc
  ytext: Y.Text
  provider: HocuspocusProvider
  undoManager: Y.UndoManager
  cancelFlush: () => void
  flush: () => boolean
  retrySave: () => void
}

/**
 * Join the collaborative session for one text file. Resolves to undefined
 * until the initial sync completes, so editors start from the shared content.
 */
export function useCollabDoc(
  socket: HocuspocusProviderWebsocket | undefined,
  projectId: string,
  file: { docId: string; path: string } | undefined,
  me: CollabUser,
) {
  const docId = file?.docId
  const path = useRef(file?.path)
  path.current = file?.path
  const [copies, setCopies] = useState<{ path: string; text: string; id: string; revision: number }[]>([])
  useEffect(() => {
    if (!copies.length) return
    // An unconfirmed recovery copy must survive an upgrade without an automatic reload.
    const hasCopy = () => true
    editing.add(hasCopy)
    return () => { editing.delete(hasCopy) }
  }, [copies.length])
  const [doc, setDoc] = useState<CollabDoc>()
  const [saveError, setSaveError] = useState<'failed' | 'full' | 'readonly'>()
  const [unsynced, setUnsynced] = useState(false)
  const [failed, setFailed] = useState<string>()
  /** Bumped to start over from the server's copy (after a refused edit). */
  const [generation, setGeneration] = useState(0)

  useEffect(() => {
    setDoc(undefined)
    setUnsynced(false)
    setFailed(undefined)
    setSaveError(undefined)
    if (!socket || !docId) return
    const ydoc = new Y.Doc()
    const ytext = ydoc.getText(TEXT_KEY)
    // Initial sync also increments the provider counter. Only keep copies for
    // local changes, and never merge an unconfirmed copy back on rejoining.
    let dirty = false
    let revision = 0
    let leaving = false
    let active = true
    let recovered = false
    let token: string | undefined
    let settle: ReturnType<typeof setTimeout> | undefined
    const draft = localDraft(me.id, projectId, docId, () => ytext.toString(),
      () => toast.warning(t('Local draft storage is unavailable. Keep this tab open until saved.')))
    const isDirty = () => dirty || provider.hasUnsyncedChanges
    const acknowledge = () => {
      if (!token || settle || !provider.synced || isDirty()) return
      provider.sendStateless('coltex/paused:' + token)
      token = undefined
    }
    const request = () => provider.sendStateless('coltex/' + (leaving ? 'flush:' : 'watch:') + revision)
    const retrySave = () => {
      if (dirty && !provider.hasUnsyncedChanges) provider.sendStateless('coltex/flush:' + revision)
    }
    const flush = () => {
      leaving = true
      if (dirty && !provider.hasUnsyncedChanges) request()
      return dirty || provider.hasUnsyncedChanges
    }
    const keepCopy = () => {
      if (dirty) {
        draft.write()
        const copy = { id: draft.id, revision, path: path.current ?? docId, text: ytext.toString() }
        setCopies(prev => [...prev, copy])
        dirty = false
      }
      setDoc(undefined)
      setUnsynced(false)
    }
    const rejoin = () => {
      keepCopy()
      setGeneration(g => g + 1)
    }
    const provider = new HocuspocusProvider({
      websocketProvider: socket,
      sessionAwareness: true,
      name: `${projectId}/${docId}`,
      document: ydoc,
      token: 'cookie',
      // Undo covers tracked-change records too, so undoing a tracked edit also drops its record.
      onSynced: () => {
        if (!recovered) {
          recovered = true
          void draft.recover().then(found => {
            if (active && found.length) setCopies(prev => [...prev, ...found.filter(c => !prev.some(x => x.id === c.id))
              .map(({ id, text, revision }) => ({ id, text, revision, path: path.current ?? docId }))])
          })
        }
        acknowledge()
        setDoc(prev => prev ?? { ydoc, ytext, provider, flush, cancelFlush: () => { leaving = false }, retrySave, undoManager: new Y.UndoManager([ytext, changesMap(ydoc)]) })
        if (dirty && !provider.hasUnsyncedChanges) request()
      },
      onUnsyncedChanges: ({ number }) => {
        setUnsynced(number > 0 || dirty)
        if (number === 0 && dirty) request()
        if (number === 0) acknowledge()
      },
      onStateless: ({ payload }) => {
        maintenanceMessage(payload)
        if (payload.startsWith('coltex/pause:')) {
          token = payload.slice('coltex/pause:'.length)
          // Let the editor finish a composition triggered by blur.
          clearTimeout(settle)
          settle = setTimeout(() => {
            settle = undefined
            draft.write()
            flush()
            acknowledge()
          }, 50)
          return
        }
        if (payload === 'coltex/resume') {
          clearTimeout(settle)
          settle = undefined
          token = undefined
          leaving = false
          return
        }
        if (!dirty || provider.hasUnsyncedChanges) return
        if (payload === 'coltex/failed:' + revision) setSaveError('failed')
        if (payload === 'coltex/storage-full:' + revision) setSaveError('full')
        if (payload === 'coltex/storage-readonly:' + revision) setSaveError('readonly')
        if (payload !== 'coltex/saved:' + revision) return
        dirty = false
        draft.saved(revision)
        acknowledge()
        setSaveError(undefined)
        setUnsynced(false)
      },
      onAuthenticated: ({ scope }) => {
        // The role may also have changed while the socket was offline.
        if (scope === 'readonly' && dirty) rejoin()
      },
      // Hocuspocus sends `permission-denied` unless the server gave a reason of its own.
      onAuthenticationFailed: ({ reason }) => {
        keepCopy()
        setFailed(!reason || reason === 'permission-denied' ? 'Access denied' : reason)
      },
      onClose: ({ event }) => {
        if (event.reason === ACCESS_CHANGED) rejoin()
        if (event.reason?.startsWith(SUGGESTION_REFUSED)) {
          toast.error('That edit was not saved: reviewers can only suggest tracked changes. The file was reloaded.')
          rejoin()
        }
      },
    })
    ydoc.on('update', (_, origin) => {
      if (origin !== provider) {
        revision++
        draft.edited(revision)
        dirty = true
        setUnsynced(true)
      }
    })
    editing.add(isDirty)
    provider.attach()
    provider.awareness?.setLocalStateField('user', me)
    return () => {
      active = false
      clearTimeout(settle)
      editing.delete(isDirty)
      draft.close()
      provider.destroy()
      ydoc.destroy()
    }
    // `me` only changes with the signed-in user, which remounts the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, projectId, docId, generation])

  // During a tab change the previous effect has not been cleaned up yet.
  const current = doc?.provider.configuration.name === `${projectId}/${docId}` ? doc : undefined
  return { doc: current, unsynced, saveError, failed, copy: copies[0], dismissCopy: () => {
    const copy = copies[0]
    if (copy) void discardDraft(copy.id, copy.revision).catch(() => {})
    setCopies(prev => prev.slice(1))
  } }
}
