// Drafts are local plain text. Never replay a Yjs update or submit a draft.
// Origin, account, project and stable doc id scope every lookup. A separate
// key per editor instance prevents one tab's receipt clearing another's work.
export type Draft = { id: string; user: string; scope: string; text: string; at: number; revision: number }
const lifetime = 24 * 60 * 60_000
let opening: Promise<IDBDatabase> | undefined
function database() {
  return opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('coltex-pending-text', 1)
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore('copies', { keyPath: 'id' })
      store.createIndex('scope', 'scope')
      store.createIndex('user', 'user')
      store.createIndex('at', 'at')
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(new Error('Local drafts unavailable'))
  })
}
async function change(fn: (store: IDBObjectStore) => void) {
  const db = await database()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('copies', 'readwrite', { durability: 'strict' })
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
    fn(tx.objectStore('copies'))
  })
}
function removeBy(store: IDBObjectStore, index: string, key: IDBKeyRange) {
  const req = store.index(index).openKeyCursor(key)
  req.onsuccess = () => {
    const cursor = req.result
    if (!cursor) return
    store.delete(cursor.primaryKey)
    cursor.continue()
  }
}
export const forgetDrafts = (user: string) => change(store => removeBy(store, 'user', IDBKeyRange.only(user)))
export const discardDraft = (id: string, revision: number) => change(store => {
  const req = store.get(id)
  req.onsuccess = () => { if (req.result?.revision <= revision) store.delete(id) }
})

export function localDraft(user: string, project: string, doc: string, read: () => string, warn: () => void) {
  const scope = JSON.stringify([user, project, doc])
  const id = [...crypto.getRandomValues(new Uint32Array(4))].join('-')
  // An active editor in another tab owns its copy until it goes away.
  let release: (() => void) | undefined
  if (navigator.locks) {
    const held = new Promise<void>(resolve => { release = resolve })
    void navigator.locks.request('coltex-draft-' + id, () => held).catch(() => {})
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  let revision = 0
  let warned = false
  const failed = () => { if (!warned) warn(); warned = true }
  const write = () => {
    if (!timer) return
    clearTimeout(timer)
    timer = undefined
    const copy: Draft = { user, id, scope, at: Date.now(), revision, text: read() }
    void change(store => store.put(copy)).catch(failed)
  }
  const hidden = () => { if (document.hidden) write() }
  window.addEventListener('pagehide', write)
  document.addEventListener('visibilitychange', hidden)
  return {
    id,
    async recover() {
      const copies: Draft[] = []
      await change(store => {
        removeBy(store, 'at', IDBKeyRange.upperBound(Date.now() - lifetime))
        const req = store.index('scope').openCursor(IDBKeyRange.only(scope))
        req.onsuccess = () => {
          const c = req.result
          if (!c) return
          const old: Draft = c.value
          if (old.id !== id && old.at > Date.now() - lifetime && old.text !== read()) copies.push(old)
          c.continue()
        }
      }).catch(failed)
      const locks = await navigator.locks?.query().catch(() => undefined)
      return copies.filter(c => !locks?.held?.some(l => l.name === 'coltex-draft-' + c.id))
    },
    edited(n: number) {
      revision = n
      timer ??= setTimeout(write, 400)
    },
    saved(n: number) {
      if (revision !== n) return
      clearTimeout(timer)
      timer = undefined
      void discardDraft(id, n).catch(failed)
    },
    write,
    close() {
      release?.()
      write()
      window.removeEventListener('pagehide', write)
      document.removeEventListener('visibilitychange', hidden)
    },
  }
}
