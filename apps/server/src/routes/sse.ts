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
  let stopped = false
  let unsubscribe: (() => void) | undefined
  let ping: NodeJS.Timeout | undefined
  const cleanup = () => {
    if (stopped) return
    stopped = true
    clearInterval(ping)
    unwatch()
    unsubscribe?.()
  }
  const stop = () => {
    // Aborting a turn can synchronously emit final events before 'close'.
    // Detach the listener before ending the response.
    cleanup()
    if (!res.destroyed && !res.writableEnded) res.end()
  }
  const unwatch = access.watch(owner, stop)
  res.once('close', cleanup)
  const write = (data: string) => {
    if (!stopped && !res.writableEnded && !res.destroyed) res.write(data)
  }
  void access.active(owner).then(ok => {
    if (!ok || stopped) return stop()
    unsubscribe = subscribe(e => write(`data: ${JSON.stringify(e)}\n\n`))
    ping = setInterval(() => write(': ping\n\n'), 15_000)
    ping.unref()
  }).catch(stop)
}
