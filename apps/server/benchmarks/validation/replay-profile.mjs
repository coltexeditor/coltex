// Preloaded in the disposable server only. No network inspector or request data.
import { Session } from 'node:inspector/promises'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { PerformanceObserver } from 'node:perf_hooks'
import { registerHooks } from 'node:module'

// Measure the synchronous response encoder, not the time a reader spends
// receiving and applying that response in a separate process.
const step = 'readSyncStep1(message.decoder, message.encoder, document);'
registerHooks({
  load(url, context, next) {
    const result = next(url, context)
    if (!url.endsWith('/hocuspocus-server.esm.js')) return result
    const src = result.source.toString()
    if (src.split(step).length !== 2) throw new Error('Unexpected sync implementation')
    return { ...result, source: src.replace(step, () =>
      "{ const t = performance.now(); " + step + " globalThis.replayFinish(globalThis.stage(document.name.split('/')[0], 'Sync'), t) }") }
  },
})
const projects = new Map()
globalThis.stage = (id, name) => (projects.get(id) ?? 'other') + name
const session = new Session()
const gc = new PerformanceObserver(list => {
  for (const e of list.getEntries()) {
    globalThis.replayCount('gcEvents')
    globalThis.replayCount('gcMs', e.duration)
  }
})
const wait = file => new Promise(resolve => {
  const timer = setInterval(() => {
    if (existsSync(file)) { clearInterval(timer); resolve() }
  }, 250)
  timer.unref()
})
async function profile() {
  await wait('/data/replay-projects.json')
  for (const [name, id] of Object.entries(JSON.parse(readFileSync('/data/replay-projects.json')))) projects.set(id, name)
  await wait('/data/replay-start')
  gc.observe({ entryTypes: ['gc'] })
  const start = process.cpuUsage()
  session.connect()
  await session.post('Profiler.enable')
  await session.post('Profiler.setSamplingInterval', { interval: 2500 })
  await session.post('Profiler.start')
  await wait('/data/replay-stop')
  const { profile } = await session.post('Profiler.stop')
  gc.disconnect()
  session.disconnect()
  writeFileSync('/data/replay.cpuprofile', JSON.stringify({ ...profile, cpu: process.cpuUsage(start) }))
}
void profile()
