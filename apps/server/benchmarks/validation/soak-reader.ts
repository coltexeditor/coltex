// Isolate expensive rehydration from the event loop timing writes and receipts.
// This process receives only disposable reader cookies via private IPC.
import { createHash } from 'node:crypto'
import { connectCollab, waitFor, type CollabClient, type ValEnv } from './lib.ts'
import { generatorMonitor } from './soak-windows.ts'

const clients = new Map<number, CollabClient>()
const sample = generatorMonitor()
process.on('disconnect', () => process.exit(1))
process.on('SIGINT', () => {})
process.on('SIGTERM', () => {})
async function run(message: { op: string; index: number; cookie: string; base: string; project: string; doc: string }) {
  const { op, index, cookie, base, project, doc } = message
  if (op === 'connect') {
    await clients.get(index)?.close()
    clients.delete(index)
    const c = await connectCollab({ base } as ValEnv, cookie, project, doc)
    clients.set(index, c)
    await waitFor(() => c.synced() && !c.provider.hasUnsyncedChanges, 'reader sync', { timeoutMs: 15_000, intervalMs: 10 })
  } else if (op === 'sample') {
    return { ...sample(), count: clients.size }
  } else if (op === 'check') {
    return [...clients].map(([id, c]) => ({ id, name: c.provider.configuration.name,
      synced: c.synced(), hash: createHash('sha256').update(c.text.toString()).digest('hex') }))
  } else if (op === 'close') {
    await Promise.all([...clients.values()].map(c => c.close()))
    clients.clear()
  } else throw new Error('Invalid reader operation')
  return clients.size
}
process.on('message', (msg: Parameters<typeof run>[0] & { seq: number }) => {
  void run(msg).then(value => process.send!({ seq: msg.seq, value }), () => process.send!({ seq: msg.seq, error: true }))
})
