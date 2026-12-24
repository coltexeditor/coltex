// Browser long-running memory check using the production web build and Playwright.
// Every scenario runs multiple cycles with CDP garbage collection before measuring.
// Synthetic projects/files and mocked Agent SSE only; no paid model or user data.
process.env.WEB_DIST = 'apps/web/dist'
import fs from 'node:fs/promises'
import path from 'node:path'
import { chromium, type BrowserContext, type Page } from 'playwright'
const { createBenchmarkApp, cookieFrom } = await import('../test/helpers.ts')

const outFile = process.argv.find(a => a.startsWith('--out='))?.slice(6)
const quick = process.argv.includes('--quick')
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d
const MB = 1024 * 1024

type Metrics = { label: string; heapUsedMB: number; heapTotalMB: number; nodes: number; documents: number; listeners: number; canvases: number; counters: any }
async function measure(client: any, page: Page, label: string): Promise<Metrics> {
  await client.send('HeapProfiler.collectGarbage')
  await sleep(60)
  await client.send('HeapProfiler.collectGarbage')
  const { metrics } = await client.send('Performance.getMetrics')
  const m = Object.fromEntries(metrics.map((x: any) => [x.name, x.value])) as Record<string, number>
  const dom = await page.evaluate(() => {
    const c = (globalThis as any).__memCounters
    return {
      counters: {
        workers: { ...c.workers }, websockets: { ...c.websockets }, eventSources: { ...c.eventSources },
        intervals: c.intervals.size, timeouts: c.timeouts.size,
      },
      canvases: (globalThis as any).document.querySelectorAll('canvas').length,
    }
  })
  return {
    label,
    heapUsedMB: round((m.JSHeapUsedSize ?? 0) / MB), heapTotalMB: round((m.JSHeapTotalSize ?? 0) / MB),
    nodes: m.Nodes ?? 0, documents: m.Documents ?? 0, listeners: m.JSEventListeners ?? 0,
    canvases: dom.canvases, counters: dom.counters,
  }
}

async function installCounters(context: BrowserContext) {
  await context.addInitScript(() => {
    const g = globalThis as any
    if (g.__memCounters) return
    const c = g.__memCounters = {
      workers: { created: 0, active: 0 }, websockets: { created: 0, active: 0 }, eventSources: { created: 0, active: 0 },
      intervals: new Set<number>(), timeouts: new Set<number>(),
    }
    const NativeWorker = g.Worker
    if (NativeWorker) {
      g.Worker = class extends NativeWorker {
        constructor(...args: any[]) {
          super(...args)
          c.workers.created++; c.workers.active++
          this.__memTerminated = false
        }
        terminate() {
          if (!this.__memTerminated) { this.__memTerminated = true; c.workers.active-- }
          return super.terminate()
        }
      }
    }
    const sockets = new Set<any>()
    g.__disconnectSockets = () => {
      for (const socket of sockets) socket.close()
    }
    const trackSocket = (Native: any, key: 'websockets' | 'eventSources') => {
      if (!Native) return Native
      return class extends Native {
        constructor(...args: any[]) {
          super(...args)
          c[key].created++; c[key].active++
          this.__memClosed = false
          const close = () => { if (!this.__memClosed) { this.__memClosed = true; c[key].active-- } }
          if (key === 'websockets') {
            sockets.add(this)
            this.addEventListener('close', () => sockets.delete(this))
          }
          this.addEventListener('close', close)
          this.addEventListener('error', () => {})
          this.__memClose = close
        }
        close(...args: any[]) {
          if (key === 'eventSources') this.__memClose()
          return super.close(...args)
        }
      }
    }
    g.WebSocket = trackSocket(g.WebSocket, 'websockets')
    g.EventSource = trackSocket(g.EventSource, 'eventSources')
    const nativeSetInterval = g.setInterval
    g.setInterval = (fn: any, delay: any, ...args: any[]) => {
      const id = nativeSetInterval(() => (typeof fn === 'function' ? fn(...args) : undefined), delay)
      c.intervals.add(id)
      return id
    }
    const nativeClearInterval = g.clearInterval
    g.clearInterval = (id: number) => { c.intervals.delete(id); return nativeClearInterval(id) }
    const nativeSetTimeout = g.setTimeout
    g.setTimeout = (fn: any, delay: any, ...args: any[]) => {
      const id = nativeSetTimeout(() => { c.timeouts.delete(id); if (typeof fn === 'function') fn(...args) }, delay)
      c.timeouts.add(id)
      return id
    }
    const nativeClearTimeout = g.clearTimeout
    g.clearTimeout = (id: number) => { c.timeouts.delete(id); return nativeClearTimeout(id) }
  })
}

const host = await createBenchmarkApp()
const base = await host.app.listen({ host: '127.0.0.1', port: 0 })
const setup = await host.app.inject({ method: 'POST', url: '/api/setup', payload: { name: 'Memory Bench', email: 'mem@bench.test', password: 'Correct-horse-1' } })
const cookie = cookieFrom(setup)
const browser = await chromium.launch()
const pdfPage = await browser.newPage()
await pdfPage.setContent('<p>Memory test page one</p><p style="break-before:page">Page two</p><p style="break-before:page">Page three</p>')
const pdf = await pdfPage.pdf()
await pdfPage.close()
host.compiler.wait = async job => {
  const out = path.join(host.outputsDir, job.projectId, job.buildId)
  await fs.mkdir(out, { recursive: true })
  await fs.writeFile(path.join(out, 'output.pdf'), pdf)
  await fs.writeFile(path.join(out, 'output.log'), 'Memory test build\n')
}
host.compiler.result = job => ({ buildId: job.buildId, status: 'success', durationMs: 5, outputFiles: ['output.pdf', 'output.log'], diagnostics: [] })

async function newProject(name: string, marker: string): Promise<{ id: string; url: string }> {
  const created = await host.app.inject({ method: 'POST', url: '/api/projects', headers: { cookie }, payload: { name } })
  if (created.statusCode !== 201) throw new Error(created.body)
  const id = created.json().id as string
  await host.store.writeFile(id, 'main.tex', `\\documentclass{article}\n\\begin{document}\n${marker}\n\\end{document}\n`)
  return { id, url: `${base}/#/project/${id}` }
}

const project1 = await newProject('Memory project', 'PROJECT-MARKER-0')
for (let i = 0; i < 100; i++) {
  await host.store.writeFile(project1.id, `f${String(i).padStart(3, '0')}.tex`, `File marker BENCH-FILE-${String(i).padStart(3, '0')}\n`.repeat(400))
}
await host.store.writeFile(project1.id, 'large.tex', `Large marker BENCH-LARGE\n${'The quick brown fox jumps over the lazy dog. '.repeat(22000)}`)
const otherProjects: Array<{ id: string; url: string }> = []
for (let i = 1; i < 5; i++) otherProjects.push(await newProject(`Memory project ${i}`, `PROJECT-MARKER-${i}`))
const allProjects = [project1, ...otherProjects]

const context = await browser.newContext({ viewport: { width: 1500, height: 950 }, locale: 'en-US' })
context.setDefaultTimeout(15000)
await context.addCookies(cookie.split('; ').map(pair => ({ url: base, name: pair.slice(0, pair.indexOf('=')), value: pair.slice(pair.indexOf('=') + 1) })))
await installCounters(context)
const results: Record<string, Metrics[]> = {}

async function newMeasuredPage() {
  const page = await context.newPage()
  const client = await context.newCDPSession(page)
  await client.send('Performance.enable')
  await client.send('HeapProfiler.enable')
  page.on('pageerror', e => { process.exitCode = 1; console.error('PAGEERROR', e.message) })
  return { page, client }
}
async function openProject(page: Page, project: { url: string; id: string }, marker: string) {
  await page.goto(project.url)
  await page.locator('.cm-content').waitFor()
  await page.waitForFunction(m => (globalThis as any).document.querySelector('.cm-content')?.textContent?.includes(m), marker)
  await page.waitForTimeout(250)
}

async function quickOpen(page: Page, name: string, marker: string) {
  await page.keyboard.press('ControlOrMeta+p')
  const dialog = page.getByRole('dialog')
  const input = dialog.getByRole('combobox')
  await input.fill(name)
  const option = page.getByRole('option', { name: new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }).first()
  await option.waitFor()
  await option.click()
  await input.waitFor({ state: 'hidden' })
  try {
    await page.waitForFunction(m => (globalThis as any).document.querySelector('.cm-content')?.textContent?.includes(m), marker, { timeout: 4000 })
  } catch (e) {
    const state = await page.evaluate(() => ({
      text: (globalThis as any).document.querySelector('.cm-content')?.textContent?.slice(0, 300),
      active: [...(globalThis as any).document.querySelectorAll('button[aria-pressed=true]')].map((b: any) => b.title),
      dialogs: (globalThis as any).document.querySelectorAll('[role=dialog]').length,
      toast: (globalThis as any).document.body.innerText.slice(-500),
    }))
    console.error('quickOpen failed', name, marker, state)
    throw e
  }
}

try {
  // 1. Repeated project/file/dialog toggles in one page.
  {
    const { page, client } = await newMeasuredPage()
    await openProject(page, project1, 'PROJECT-MARKER-0')
    const m: Metrics[] = []
    m.push(await measure(client, page, 'baseline'))
    const filesPerCycle = quick ? 25 : 100
    for (let cycle = 1; cycle <= (quick ? 2 : 3); cycle++) {
      for (let i = 0; i < filesPerCycle; i++) {
        const n = String((i * 7 + cycle) % 100).padStart(3, '0')
        await quickOpen(page, `f${n}.tex`, `BENCH-FILE-${n}`)
      }
      // Dialog open/close.
      for (let i = 0; i < 15; i++) {
        await page.getByRole('button', { name: 'Share', exact: true }).click()
        const dialog = page.getByRole('dialog')
        await dialog.waitFor()
        await page.keyboard.press('Escape')
        await dialog.waitFor({ state: 'hidden' })
      }
      m.push(await measure(client, page, `cycle${cycle}`))
    }
    results.fileSwitchesAndDialogs = m
    await page.close()
  }

  // 2. Project switching and large document open/close.
  {
    const { page, client } = await newMeasuredPage()
    await openProject(page, project1, 'PROJECT-MARKER-0')
    const m: Metrics[] = [await measure(client, page, 'baseline')]
    for (let cycle = 1; cycle <= 3; cycle++) {
      for (let i = 0; i < 12; i++) {
        const p = allProjects[i % allProjects.length]!
        const idx = allProjects.indexOf(p)
        await page.evaluate(id => { (globalThis as any).location.hash = `#/project/${id}` }, p.id)
        await page.waitForFunction(m => (globalThis as any).document.querySelector('.cm-content')?.textContent?.includes(m), `PROJECT-MARKER-${idx}`)
      }
      await page.evaluate(id => { (globalThis as any).location.hash = `#/project/${id}` }, project1.id)
      await page.waitForFunction(() => (globalThis as any).document.querySelector('.cm-content')?.textContent?.includes('PROJECT-MARKER-0'))
      await quickOpen(page, 'large.tex', 'BENCH-LARGE')
      await quickOpen(page, 'main.tex', 'PROJECT-MARKER-0')
      m.push(await measure(client, page, `cycle${cycle}`))
    }
    results.projectSwitchesAndLargeDoc = m
    await page.close()
  }

  // 3. PDF pane open/close, zoom and page movement.
  {
    const { page, client } = await newMeasuredPage()
    await openProject(page, project1, 'PROJECT-MARKER-0')
    const m: Metrics[] = [await measure(client, page, 'baseline')]
    await page.locator('.pdfViewer .page canvas').first().waitFor()
    for (let cycle = 1; cycle <= 3; cycle++) {
      for (let i = 0; i < 10; i++) {
        await page.getByRole('button', { name: 'View', exact: true }).click()
        await page.getByRole('menuitemradio', { name: 'Editor only', exact: true }).click()
        await page.waitForFunction(() => {
          const el = (globalThis as any).document.querySelector('#preview') as any
          return !el || el.getBoundingClientRect().width < 5
        })
        await page.getByRole('button', { name: 'View', exact: true }).click()
        await page.getByRole('menuitemradio', { name: 'Editor & PDF', exact: true }).click()
        await page.waitForFunction(() => {
          const el = (globalThis as any).document.querySelector('#preview') as any
          return el && el.getBoundingClientRect().width > 100
        })
        await page.locator('.pdfViewer .page canvas').first().waitFor()
      }
      // Zoom in/out and scroll the PDF pages.
      const zoomIn = page.getByRole('button', { name: 'Zoom in', exact: true }).first()
      const zoomOut = page.getByRole('button', { name: 'Zoom out', exact: true }).first()
      if (await zoomIn.count()) {
        for (let i = 0; i < 4; i++) await zoomIn.click()
        for (let i = 0; i < 4; i++) await zoomOut.click()
      }
      const viewport = page.locator('[data-radix-scroll-area-viewport]:has(.pdfViewer)').first()
      if (await viewport.count()) await viewport.evaluate(el => { el.scrollTop += 400; el.scrollLeft += 0 })
      await page.waitForTimeout(120)
      m.push(await measure(client, page, `cycle${cycle}`))
    }
    results.pdfOpenCloseZoom = m
    await page.close()
  }

  // 4. Review panel open/close and search worker lifecycle.
  {
    const { page, client } = await newMeasuredPage()
    await openProject(page, project1, 'PROJECT-MARKER-0')
    const m: Metrics[] = [await measure(client, page, 'baseline')]
    for (let cycle = 1; cycle <= 3; cycle++) {
      for (let i = 0; i < 25; i++) {
        await page.getByRole('button', { name: 'Review', exact: true }).click()
        await page.locator('[data-review-list]').waitFor()
        await page.getByRole('button', { name: 'Review', exact: true }).click()
        await page.locator('[data-review-list]').waitFor({ state: 'hidden' })
      }
      for (let i = 0; i < 10; i++) {
        await page.getByRole('button', { name: 'Search', exact: true }).click()
        const input = page.getByPlaceholder('Search in project')
        await input.waitFor()
        await input.fill(`BENCH-FILE-${String((cycle * 10 + i) % 100).padStart(3, '0')}`)
        await page.locator('[data-search-results], .search-results').first().waitFor({ timeout: 3000 }).catch(() => {})
        await page.waitForTimeout(500)
        await page.getByRole('button', { name: 'Search', exact: true }).click()
        await page.locator('input[placeholder="Search in project"]').waitFor({ state: 'hidden' })
        await page.waitForTimeout(80)
      }
      m.push(await measure(client, page, `cycle${cycle}`))
    }
    results.reviewAndSearchWorkers = m
    await page.close()
  }

  // 5. Agent mocked long conversation, panel toggles and project switch.
  {
    const { page, client } = await newMeasuredPage()
    await page.route('**/api/ai/status', r => r.fulfill({ json: { available: true, model: null, models: [], thinkingLevel: 'off', auto: { on: false }, web: false } }))
    const history = Array.from({ length: 60 }, (_, i) => i % 2 === 0
      ? { kind: 'user', id: `u${i}`, text: `Historical synthetic question ${i}`, attachments: [] }
      : { kind: 'assistant', id: `a${i}`, text: `Historical synthetic answer ${i} `.repeat(20) })
    await page.route('**/ai/session/events', r => r.fulfill({
      contentType: 'text/event-stream',
      body: 'retry: 60000\ndata: ' + JSON.stringify({ type: 'snapshot', state: { id: 's', running: false, items: history, changes: { files: [] } } }) + '\n\n',
    }))
    await page.route('**/ai/session/abort', r => r.fulfill({ json: { ok: true } }))
    await page.addInitScript(() => {
      const g = globalThis as any
      const Native = g.EventSource
      if (!Native) return
      // Keep counter wrapper from the context initializer, storing streams for synthetic events.
      const Base = g.EventSource
      g.EventSource = class extends Base {
        constructor(...args: any[]) {
          super(...args)
          if (String(this.url).endsWith('/ai/session/events')) {
            g.__agentStream = this
          }
        }
      }
      void Native
    })
    await openProject(page, project1, 'PROJECT-MARKER-0')
    const m: Metrics[] = [await measure(client, page, 'baseline')]
    for (let cycle = 1; cycle <= 3; cycle++) {
      await page.getByRole('button', { name: 'Agent', exact: true }).click()
      await page.locator('[data-tool=ai]').waitFor()
      await page.waitForFunction(() => !!(globalThis as any).__agentStream)
      await page.evaluate(() => {
        const g = globalThis as any
        const stream = g.__agentStream
        const send = (event: object) => stream.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(event) }))
        const id = `stream-${Date.now()}`
        send({ type: 'running', running: true })
        send({ type: 'item', item: { kind: 'assistant', id, text: '' } })
        for (let i = 0; i < (g.__memStress ? 1500 : 300); i++) send({ type: 'delta', id, text: 'delta ' })
        for (let i = 0; i < 80; i++) {
          send({ type: 'item', item: { kind: 'user', id: `u-extra-${i}`, text: `Extra ${i}`, attachments: [] } })
          send({ type: 'item', item: { kind: 'assistant', id: `a-extra-${i}`, text: `Answer ${i} `.repeat(15) } })
        }
        send({ type: 'running', running: false })
      })
      await page.waitForTimeout(150)
      // Switch panel and project to unmount/reconnect; abort while running once.
      await page.getByRole('button', { name: 'Files', exact: true }).click()
      await page.locator('[data-tool=files]').waitFor()
      await page.getByRole('button', { name: 'Agent', exact: true }).click()
      await page.locator('[data-tool=ai]').waitFor()
      await page.evaluate(() => {
        const g = globalThis as any
        const stream = g.__agentStream
        stream.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ type: 'running', running: true }) }))
      })
      const stop = page.getByRole('button', { name: 'Stop', exact: true })
      if (await stop.count()) await stop.click().catch(() => {})
      await page.evaluate(id => { (globalThis as any).location.hash = `#/project/${id}` }, otherProjects[0]!.id)
      await page.waitForFunction(() => (globalThis as any).document.querySelector('.cm-content')?.textContent?.includes('PROJECT-MARKER-1'))
      await page.waitForTimeout(200)
      await page.evaluate(id => { (globalThis as any).location.hash = `#/project/${id}` }, project1.id)
      await page.waitForFunction(() => (globalThis as any).document.querySelector('.cm-content')?.textContent?.includes('PROJECT-MARKER-0'))
      m.push(await measure(client, page, `cycle${cycle}`))
    }
    results.agentMockedLongConversation = m
    await page.close()
  }

  // 6. WebSocket offline/reconnect cycles.
  {
    const { page, client } = await newMeasuredPage()
    await openProject(page, project1, 'PROJECT-MARKER-0')
    const m: Metrics[] = [await measure(client, page, 'baseline')]
    for (let cycle = 1; cycle <= 3; cycle++) {
      for (let i = 0; i < 5; i++) {
        // Chromium can keep an existing socket alive in offline mode.
        // Force a transport close and wait for traffic on a replacement socket.
        const replacement = page.waitForEvent('websocket', ws => ws.url().includes('/api/collab'))
          .then(socket => socket.waitForEvent('framereceived'))
        await context.setOffline(true)
        await page.evaluate(() => (globalThis as any).__disconnectSockets())
        await context.setOffline(false)
        await replacement
        await page.waitForFunction(() => (globalThis as any).__memCounters.websockets.active === 1)
        await page.waitForTimeout(350)
      }
      m.push(await measure(client, page, `cycle${cycle}`))
    }
    results.websocketOfflineReconnect = m
    await page.close()
  }

  const output = JSON.stringify({ quick, results }, null, 2)
  if (outFile) await fs.writeFile(outFile, output)
  console.log(JSON.stringify({ ok: !process.exitCode, outFile: outFile ?? null, scenarios: Object.keys(results) }))
} finally {
  await browser.close()
  await host[Symbol.asyncDispose]()
}
