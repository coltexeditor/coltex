import { healthySoakCounters } from '../benchmarks/validation/soak-evidence.ts'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { SoakHttp, watchReceipt } from '../benchmarks/validation/soak-probes.ts'

test('soak counts each request once, including errors outside the reader loop and broken bodies', async () => {
  const totals = { httpRequests: 0, http5xx: 0, httpErrors: 0 }
  const http = new SoakHttp(totals)
  const file = '/projects/private/files/secret.tex?token=private'
  const read = () => http.measure('GET', file, async () => new Response('abc'))
  assert.equal(await (await read()).text(), 'abc')
  await http.measure('POST', '/projects/private/review/threads', async () => new Response(null, { status: 200 }))
  await http.measure('DELETE', '/projects/private/review/threads/private', async () => new Response(null, { status: 204 }))
  await http.measure('GET', '/projects/private/builds/private/output.pdf', async () =>
    new Response('private', { status: 503, headers: { 'x-request-id': 'req-7', 'set-cookie': 'private' } }))
  await http.measure('GET', file, async () => new Response(null, { status: 403 }))
  await assert.rejects(http.measure('GET', file, async () => { throw new Error('private') }))
  await assert.rejects(http.measure('GET', file, async () =>
    new Response(new ReadableStream({ start(c) { c.error(new Error('private')) } }))))
  assert.deepEqual(totals, { httpRequests: 7, http5xx: 1, httpErrors: 5 })
  assert.deepEqual(http.errors, { '4xx': 1, '5xx': 1, network: 1, body: 1, unexpected: 1 })
  assert.equal(http.failures[1]?.requestId, 'req-7')
  assert.equal(http.routes['GET /projects/:project/files/:file']?.total, 4)
  assert.equal(http.routes['GET /projects/:project/files/:file']?.statuses[200], 2)
  assert.doesNotMatch(JSON.stringify(http.snapshot()), /private|secret/)
  for (let i = 0; i < 60; i++) await http.measure('GET', '/admin/stats', async () => new Response(null, { status: 500 }))
  assert.equal(http.snapshot().failures.length, 50)
  assert.equal(totals.http5xx, 61)
})

test('a sampled save requires an ACK followed by its own durable receipt and never flushes', async () => {
  const sent: string[] = []
  const client = Object.assign(new EventEmitter(), {
    hasUnsyncedChanges: true, sendStateless: (s: string) => sent.push(s),
  })
  const start = (id: number, ms = 1000) =>
    watchReceipt(client as unknown as Parameters<typeof watchReceipt>[0], id, performance.now(), ms)
  const reply = (payload: string) => client.emit('stateless', { payload })
  const result = start(1)
  reply('coltex/saved:1')
  assert.equal(sent.length, 0)
  client.hasUnsyncedChanges = false
  client.emit('unsyncedChanges')
  client.emit('unsyncedChanges')
  assert.deepEqual(sent, ['coltex/watch:1'])
  reply('coltex/failed:2')
  reply('coltex/saved:1')
  const { ackMs, savedMs } = await result
  assert.ok(savedMs >= ackMs)
  const failed = start(2)
  reply('coltex/saved:1')
  reply('coltex/failed:2')
  await assert.rejects(failed, /failed receipt/)
  const closed = start(3)
  client.emit('close')
  await assert.rejects(closed, /closed/)
  await assert.rejects(start(4, 5), /receipt timeout/)
  client.hasUnsyncedChanges = true
  await assert.rejects(start(5, 5), /ack timeout/)
  assert.deepEqual(client.eventNames(), [])
})

test('hourly evidence rejects HTTP failures, sparse samples, lost pairs and mismatched totals', async () => {
  const { serverHours, verifyServerHours } = await import('../benchmarks/validation/soak-evidence.ts')
  const routes = ['GET /history', 'POST /history/commit', 'GET /review', 'POST /review/threads',
    'POST /review/changes/accept', 'POST /review/changes/reject']
  const lines: string[] = []
  const client = Object.fromEntries(routes.map(route => [route.replace(' /', ' /projects/:project/'), { total: 240, ok: 240, errors: 0 }]))
  for (let h = 0; h < 8; h++) for (const route of routes) for (let i = 0; i < 30; i++) {
    const [method, path] = route.split(' ')
    const reqId = 'req-' + lines.length
    lines.push(JSON.stringify({ reqId, time: 1000 + h * 3600000 + i, req: { method, url: '/api/projects/example' + path + '?limit=5' } }),
      JSON.stringify({ reqId, res: { statusCode: 200 }, responseTime: i }))
  }
  const verify = async (input: string[]) => verifyServerHours(await serverHours(input, 1000, 28800), 1000, 28800, client)
  await verify(lines)
  await assert.rejects(verify([...lines, '[onStoreDocument] Error: Document save failed, retrying']), /storeErrors/)
  await assert.rejects(verify([...lines.slice(0, -1)]), /pending/)
  await assert.rejects(verify([lines[0]!, '{"reqId":"req-0","res":{"statusCode":200}}', ...lines.slice(2)]), /incomplete/)
  await assert.rejects(verify([lines[0]!, lines[1]!.replace('200', '503'), ...lines.slice(2)]), /rejected/)
  await assert.rejects(verify(lines.slice(2)), /sparse/)
  await assert.rejects(verify([...lines, ...lines.slice(0, 2)]), /count mismatch/)
})

test('journal samples count individual and grouped entries without exposing filenames', async () => {
  const { journalSample } = await import('../benchmarks/validation/soak-evidence.ts')
  const fs = await import('node:fs/promises')
  const dir = await fs.mkdtemp((await import('node:os')).tmpdir() + '/review-sample-')
  try {
    await fs.writeFile(dir + '/first.pending', 'x')
    await fs.mkdir(dir + '/project-review.pending')
    await fs.writeFile(dir + '/project-review.pending/other.pending', 'y')
    const { oldestMs, ...counts } = await journalSample(dir)
    assert.ok(oldestMs >= 0)
    assert.deepEqual(counts, { files: 2, reviewFiles: 1 })
  } finally { await fs.rm(dir, { recursive: true, force: true }) }
})

test('journal gates distinguish transient writes, sustained queues and old recovery files', async () => {
  const { journalHealthy } = await import('../benchmarks/validation/soak-evidence.ts')
  const sample = (files: number, oldestMs = 0) => ({ journal: { files, reviewFiles: files, oldestMs } })
  const drained = sample(0)
  assert.ok(journalHealthy([sample(12), sample(9), drained]))
  assert.ok(!journalHealthy([sample(1, 500_000), drained]))
  assert.ok(!journalHealthy([sample(10), sample(9), sample(8), drained]))
  assert.ok(!journalHealthy([{}, drained]))
  assert.ok(!journalHealthy([sample(1)]))
})

test('every soak sample explicitly reports its schema and all error counters', () => {
  const valid = { schema: 2, saveFailure: 0, saveRetry: 0, reviewCleanupFailure: 0 }
  assert.ok(healthySoakCounters(valid))
  for (const key of Object.keys(valid)) {
    for (const bad of [undefined, null, 1, -1, '0', false, NaN]) {
      assert.equal(healthySoakCounters({ ...valid, [key]: bad }), false)
    }
  }
})

test('a failed soak retains phase timings and anonymous pending routes', async () => {
  const { reviewHours, serverHours } = await import('../benchmarks/validation/soak-evidence.ts')
  const evidence = await serverHours([JSON.stringify({ reqId: 'secret', time: 10,
    req: { method: 'POST', url: '/api/projects/private/history/commit' } })], 0, 7200)
  assert.deepEqual(evidence.pendingRoutes, { 'POST /history/commit': 1 })
  assert.equal(evidence.pending, 1)
  assert.doesNotMatch(JSON.stringify(evidence), /secret|private/)
  const sample = (elapsedMs: number, phase = 'soak') => ({ elapsedMs, phase, containers: { process: {
    soak: { reviewReplicaCount: 2, reviewReplicaMs: 14, reviewReplicaMaxMs: 9, delayMaxMs: 17 },
  } } })
  const hours = reviewHours([sample(100), sample(3600000), sample(3600001), sample(5000000, 'release')], 7200)
  assert.deepEqual(hours[0]!.stages.reviewReplica, { count: 4, totalMs: 28, maxMs: 9 })
  assert.equal(hours[1]!.samples, 1)
  assert.equal(hours[1]!.delayMaxMs, 17)
})

test('a late ACK and late receipt are evidence only, never a successful on-time probe', async () => {
  const events: string[] = []
  const client = Object.assign(new EventEmitter(), {
    hasUnsyncedChanges: true, sendStateless: (s: string) => events.push(s),
  })
  const timedOut = Promise.withResolvers<void>()
  const result = watchReceipt(client as unknown as Parameters<typeof watchReceipt>[0], 11, performance.now(), 10, {
    timeout(reason) { events.push(reason); timedOut.resolve() },
    finish(status) { events.push(status) },
    graceMs: 1000,
  })
  await timedOut.promise
  client.hasUnsyncedChanges = false
  client.emit('unsyncedChanges')
  client.emit('stateless', { payload: 'coltex/saved:10' })
  client.emit('stateless', { payload: 'coltex/saved:11' })
  await assert.rejects(result, /ack timeout/)
  assert.deepEqual(events, ['ack timeout', 'coltex/watch:11', 'saved'])
  assert.deepEqual(client.eventNames(), [])
})

test('missing, disconnected and failed late receipts stay distinct and detach all listeners', async () => {
  for (const status of ['unconfirmed', 'closed', 'failed']) {
    const events: string[] = []
    const client = Object.assign(new EventEmitter(), { hasUnsyncedChanges: false, sendStateless() {} })
    const result = watchReceipt(client as unknown as Parameters<typeof watchReceipt>[0], 4, performance.now(), 10, {
      timeout(reason) {
        events.push(reason)
        if (status === 'closed') queueMicrotask(() => client.emit('close'))
        if (status === 'failed') queueMicrotask(() => client.emit('stateless', { payload: 'coltex/storage-full:4' }))
      },
      finish(result) { events.push(result) },
      graceMs: status === 'unconfirmed' ? 10 : 1000,
    })
    await assert.rejects(result, /receipt timeout/)
    assert.deepEqual(events, ['receipt timeout', status])
    assert.deepEqual(client.eventNames(), [])
  }
})
