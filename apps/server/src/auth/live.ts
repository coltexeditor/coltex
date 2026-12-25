import { AsyncLocalStorage } from 'node:async_hooks'
import type { FastifyRequest } from 'fastify'
import type { ProjectService } from '../projects/service.ts'
import type { Db } from '../db/client.ts'
import { ForbiddenError } from '../errors.ts'

type Owner = { sessionId: string; userId: string; projectId?: string }
type Lease = Owner & { stop: () => void }
const current = new AsyncLocalStorage<Owner & { access: LiveAccess }>()
const instances = new WeakMap<Db, LiveAccess>()

export function liveAccess(db: Db) {
  let access = instances.get(db)
  if (!access) instances.set(db, access = new LiveAccess(db))
  return access
}

// Turns outlive the HTTP response. Keep the initiating device in the async
// chain, even when several devices share one conversation.
export function asDevice<T>(db: Db, req: FastifyRequest, run: () => T, projectId?: string): T {
  if (!req.sessionId || !req.user) throw new ForbiddenError('Session expired')
  return current.run({ access: liveAccess(db), userId: req.user.id, sessionId: req.sessionId, projectId }, run)
}

export function watchTurn(stop: () => void) {
  const owner = current.getStore()
  return owner?.access.watch(owner, stop)
}

export async function verifyDevice() {
  const owner = current.getStore()
  if (owner && !await owner.access.active(owner)) throw new ForbiddenError('Session expired')
}

// Invoke inside the mutation lock, after any remote lookup or checkpoint.
export async function verifyWriter(projects: ProjectService, projectId: string, userId: string, role: 'owner' | 'editor' = 'editor') {
  await projects.requireAccess(projectId, userId, role)
  await verifyDevice()
}

class LiveAccess {
  private readonly db: Db
  private readonly leases = new Set<Lease>()
  private checking = false

  constructor(db: Db) { this.db = db }

  watch(owner: Owner, stop: () => void) {
    const lease = { ...owner, stop }
    this.leases.add(lease)
    return () => this.leases.delete(lease)
  }

  closeAll() {
    for (const lease of this.leases) {
      this.leases.delete(lease)
      lease.stop()
    }
  }

  close(userId: string, sessionId?: string, projectId?: string) {
    for (const lease of this.leases) {
      if (lease.userId !== userId || (sessionId && lease.sessionId !== sessionId) ||
          (projectId && lease.projectId !== projectId)) continue
      this.leases.delete(lease)
      lease.stop()
    }
  }

  private async valid(ids: string[]) {
    const { rows } = await this.db.$client.query<{ id: string; user_id: string }>(
      'select s.id, s.user_id from session s join "user" u on s.user_id=u.id where s.id=any($1::text[]) and s.expires_at>now() and u.banned is not true', [ids])
    return new Map(rows.map(r => [r.id, r.user_id]))
  }

  async active(owner: Owner) {
    return (await this.valid([owner.sessionId])).get(owner.sessionId) === owner.userId
  }

  // Batched reconciliation also catches out-of-process CLI resets and missed hooks.
  async reconcile() {
    if (this.checking || !this.leases.size) return
    this.checking = true
    const batch = [...this.leases]
    try {
      const valid = await this.valid([...new Set(batch.map(l => l.sessionId))])
      for (const l of batch) {
        if (valid.get(l.sessionId) !== l.userId && this.leases.delete(l)) l.stop()
      }
    } finally { this.checking = false }
  }
}
