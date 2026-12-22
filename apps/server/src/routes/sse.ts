import type { FastifyReply } from 'fastify'

/** Server-sent events: a snapshot first, then live updates. */
export function streamEvents<T>(reply: FastifyReply, subscribe: (send: (e: T) => void) => () => void): void {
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
  const unsubscribe = subscribe(e => res.write(`data: ${JSON.stringify(e)}\n\n`))
  const ping = setInterval(() => res.write(': ping\n\n'), 15_000)
  ping.unref()
  // A GET request can finish long before its streaming response closes.
  res.once('close', () => {
    clearInterval(ping)
    unsubscribe()
  })
}
