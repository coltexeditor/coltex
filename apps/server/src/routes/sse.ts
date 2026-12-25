import type { Db } from '../db/client.ts'
import { liveAccess } from '../auth/live.ts'
import type { FastifyReply } from 'fastify'

/** Server-sent events: a snapshot first, then live updates. */
export function streamEvents<T>(db: Db, reply: FastifyReply, subscribe: (send: (e: T) => void) => () => void): void {
  const { sessionId, user, params } = reply.request
  if (!sessionId || !user) throw new Error('Missing stream identity')
  reply.hijack()
  const res = reply.raw
  // The client may have gone away during an asynchronous permission or data lookup.
  if (res.destroyed || res.writableEnded) return
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-store',
    connection: 'keep-alive',
    // Tell reverse proxies (nginx) not to buffer the stream.
    'x-accel-buffering': 'no',
  })
  const access = liveAccess(db)
  const owner = { userId: user.id, sessionId, projectId: (params as { id?: string })?.id }
  const stop = () => res.end()
  const unwatch = access.watch(owner, stop)
  void access.active(owner).then(ok => { if (!ok) stop() }, stop)
  const unsubscribe = subscribe(e => res.write(`data: ${JSON.stringify(e)}\n\n`))
  const ping = setInterval(() => res.write(': ping\n\n'), 15_000)
  ping.unref()
  // A GET request can finish long before its streaming response closes.
  res.once('close', () => {
    clearInterval(ping)
    unwatch()
    unsubscribe()
  })
}
