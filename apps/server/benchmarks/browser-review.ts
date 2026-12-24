// Browser-level review editing benchmark using the production web build.
// Runs against an isolated benchmark database and synthetic projects only.
// Usage: node --env-file-if-exists=.env benchmarks/browser-review.ts [--quick]
process.env.WEB_DIST = process.env.BENCH_WEB_DIST ?? 'apps/web/dist'
import fs from 'node:fs/promises'
import assert from 'node:assert/strict'
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright'
import { HocuspocusProvider } from '@hocuspocus/provider'
import * as Y from 'yjs'
import { TEXT_KEY } from '@coltex/review'
import { commentMessages, commentThreads, user } from '../src/db/schema.ts'
import { makeText, seedReview, type ReviewKind as ChangeKind } from './review-fixture.ts'
const { createBenchmarkApp, cookieFrom } = await import('../test/helpers.ts')

const quick = process.argv.includes('--quick')
const coverage = process.argv.includes('--coverage')
const outFile = process.argv.find(a => a.startsWith('--out='))?.slice(6)
const median = (xs: number[]) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  return +s[Math.floor(s.length / 2)]!.toFixed(2)
}
const p95 = (xs: number[]) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  return +s[Math.max(0, Math.ceil(s.length * 0.95) - 1)]!.toFixed(2)
}
const max = (xs: number[]) => (xs.length ? +Math.max(...xs).toFixed(2) : null)

async function seedProject(host: Awaited<ReturnType<typeof createBenchmarkApp>>, cookie: string, size: number, count: number, kind: ChangeKind) {
  const created = await host.app.inject({ method: 'POST', url: '/api/projects', headers: { cookie }, payload: { name: `Review bench ${Date.now()}` } })
  if (created.statusCode !== 201) throw new Error(`project create failed: ${created.body}`)
  const projectId = created.json().id as string
  const text = makeText(size)
  const write = await host.app.inject({
    method: 'PUT', url: `/api/projects/${projectId}/files/main.tex`,
    headers: { cookie, 'content-type': 'text/plain' }, payload: text,
  })
  if (write.statusCode !== 204) throw new Error(`file write failed: ${write.body}`)
  const resolved = await host.app.inject({ method: 'GET', url: `/api/projects/${projectId}/docs/resolve?path=main.tex`, headers: { cookie } })
  const docId = resolved.json().docId as string
  const conn = await host.collab.hocuspocus.openDirectConnection(`${projectId}/${docId}`)
  try {
    const { threads, changes, text: initial } = seedReview(conn.document!, count, kind, projectId)
    if (threads.length) {
      const [author] = await host.db.select({ id: user.id }).from(user)
      await host.db.transaction(async tx => {
        await tx.insert(commentThreads).values(threads.map(id => ({ id, projectId, docId, createdBy: author!.id })))
        await tx.insert(commentMessages).values(threads.map(threadId => ({
          id: 'msg-' + threadId, threadId, userId: author!.id, content: 'Please check this passage ' + threadId,
        })))
      })
    }
    await host.collab.flushProject(projectId)
    return { projectId, docId, changes, threads: threads.length, initialLength: initial.length }
  } finally {
    await conn.disconnect()
  }
}

async function setTracking(host: Awaited<ReturnType<typeof createBenchmarkApp>>, cookie: string, projectId: string, on: boolean) {
  const res = await host.app.inject({
    method: 'PUT', url: `/api/projects/${projectId}/review/track-changes`,
    headers: { cookie }, payload: { everyone: on, users: [] },
  })
  if (res.statusCode !== 200) throw new Error(`track failed: ${res.body}`)
}

async function installInstrumentation(page: Page) {
  await page.evaluate(() => {
    const g = globalThis as any
    const old = g.__benchCleanup as (() => void) | undefined
    old?.()
    const state = g.__bench = {
      samples: [] as any[],
      longs: [] as number[],
      pending: null as any,
      observer: null as any,
    }
    const longObs = new g.PerformanceObserver((list: any) => {
      for (const entry of list.getEntries()) state.longs.push(entry.duration)
    })
    longObs.observe({ type: 'longtask', buffered: true })
    const content = g.document.querySelector('.cm-content')
    const observer = new g.MutationObserver(() => {
      const p = state.pending
      if (p && p.dom === null) {
        p.dom = g.performance.now()
        // Never count a frame scheduled before the edit reached the DOM.
        g.requestAnimationFrame(() => { p.raf = g.performance.now() })
      }
    })
    if (content) observer.observe(content, { subtree: true, childList: true, characterData: true, attributes: true })
    state.observer = observer
    const push = (p: any) => {
      if (!p) return
      state.samples.push({ kind: p.kind, domMs: p.dom === null ? null : +(p.dom - p.start).toFixed(2), rafMs: p.raf === null ? null : +(p.raf - p.start).toFixed(2) })
    }
    const begin = (kind: string) => {
      if (state.pending) push(state.pending)
      const p = { kind, start: g.performance.now(), dom: null as number | null, raf: null as number | null }
      state.pending = p
    }
    const keydown = (e: any) => {
      if (!e.isTrusted) return
      begin(['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key) ? 'selection' : 'key')
    }
    const beforeinput = (e: any) => {
      if (!e.isTrusted) return
      const p = state.pending
      if (!p || p.dom !== null) begin('beforeinput')
    }
    g.document.addEventListener('keydown', keydown, true)
    g.document.addEventListener('beforeinput', beforeinput, true)
    g.__benchBegin = (kind: string) => begin(kind)
    g.__benchFlush = () => {
      if (state.pending) push(state.pending)
      state.pending = null
      const samples = state.samples.splice(0)
      const longs = state.longs.splice(0)
      return {
        dom: samples.map((s: any) => s.domMs).filter((x: number | null) => x !== null),
        raf: samples.map((s: any) => s.rafMs).filter((x: number | null) => x !== null),
        kinds: samples.reduce((acc: Record<string, number>, s: any) => { acc[s.kind] = (acc[s.kind] ?? 0) + 1; return acc }, {}),
        longs,
        raw: samples.slice(0, 8),
      }
    }
    g.__benchCleanup = () => {
      g.document.removeEventListener('keydown', keydown, true)
      g.document.removeEventListener('beforeinput', beforeinput, true)
      observer.disconnect()
      longObs.disconnect()
    }
  })
}
async function runPage(page: Page, url: string, options: { panelOpen: boolean; count: number }) {
  await page.goto(url)
  await page.locator('.cm-content').waitFor()
  await page.waitForTimeout(400)
  if (options.panelOpen) {
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.locator('[data-review-list]').waitFor()
    await page.waitForFunction(n => (globalThis as any).document.querySelectorAll('[data-review-list] [data-focused]').length === n, options.count)
    await page.waitForTimeout(500)
  }
  await installInstrumentation(page)
  // Click a visible line near the top and move home; this leaves the document stable.
  const lines = page.locator('.cm-line')
  await lines.nth(Math.min(4, (await lines.count()) - 1)).click()
  await page.keyboard.press('Home')
  await page.waitForTimeout(80)
  return async (kind: string, action: () => Promise<void>, settleMs = 120) => {
    await page.evaluate(k => {
      const w = globalThis as any
      w.__benchFlush()
      if (k === 'ime' || k === 'paste') w.__benchBegin(k)
    }, kind)
    await action()
    await page.waitForTimeout(settleMs)
    return await page.evaluate(() => (globalThis as any).__benchFlush())
  }
}

async function runScenario(browser: Browser, context: BrowserContext, host: Awaited<ReturnType<typeof createBenchmarkApp>>, cookie: string, base: string, cfg: {
  size: number; count: number; kind: ChangeKind; tracking: boolean; panelOpen: boolean; actions: string[]; label: string
}) {
  const { projectId, docId, changes, threads, initialLength } = await seedProject(host, cookie, cfg.size, cfg.count, cfg.kind)
  await setTracking(host, cookie, projectId, cfg.tracking)
  const page = await context.newPage()
  const pageErrors: string[] = []
  page.on('pageerror', e => pageErrors.push(e.message))
  const metrics: Record<string, any> = {}
  try {
    const act = await runPage(page, `${base}/#/project/${projectId}`, { panelOpen: cfg.panelOpen, count: cfg.count })
    const initialCards = await page.locator('[data-review-list] [data-focused]').count()
    assert.equal(initialCards, cfg.panelOpen ? cfg.count : 0)
    if (cfg.actions.includes('type')) {
      // 20 individual key presses with enough time for the next frame to settle.
      const sample = await act('key', async () => {
        for (let i = 0; i < 20; i++) {
          await page.keyboard.press('x')
          await page.waitForFunction(() => (globalThis as any).__bench.pending?.raf != null)
        }
      }, 150)
      metrics.type = summarize(sample)
      assert.equal(sample.raf.length, 20, 'missing input frames')
    }
    if (cfg.actions.includes('typeBurst')) {
      const sample = await act('key', async () => {
        await page.keyboard.type('lorem ipsum dolor sit amet ', { delay: 0 })
      }, 200)
      metrics.typeBurst = summarize(sample)
    }
    if (cfg.actions.includes('delete')) {
      await page.keyboard.press('End')
      await page.keyboard.press('Shift+Home')
      const sample = await act('key', async () => {
        await page.keyboard.press('Backspace')
      }, 150)
      metrics.delete = summarize(sample)
    }
    if (cfg.actions.includes('replace')) {
      const lines = page.locator('.cm-line')
      await lines.nth(3).click()
      await page.keyboard.press('Home')
      await page.keyboard.press('Shift+End')
      const sample = await act('beforeinput', async () => {
        await page.keyboard.insertText('Replacement line with some new text')
      }, 150)
      metrics.replace = summarize(sample)
    }
    if (cfg.actions.includes('paste')) {
      const lines = page.locator('.cm-line')
      await lines.nth(2).click()
      await page.keyboard.press('Home')
      const sample = await act('paste', async () => {
        await page.locator('.cm-content').evaluate((el, text) => {
          const view = (el as any).ownerDocument.defaultView
          const data = new view.DataTransfer()
          data.setData('text/plain', text)
          el.dispatchEvent(new view.ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
        }, 'Pasted paragraph with words and references.\n'.repeat(40))
      }, 250)
      assert.ok(sample.dom.length, 'paste did not update the editor')
      metrics.paste = summarize(sample)
    }
    if (cfg.actions.includes('cursor')) {
      const sample = await act('selection', async () => {
        for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowDown')
      }, 120)
      metrics.cursor = summarize(sample)
    }
    if (cfg.actions.includes('multi')) {
      const sample = await act('key', async () => {
        const line = page.locator('.cm-line').nth(3)
        await line.dblclick({ position: { x: 45, y: 8 } })
        await page.keyboard.press('ControlOrMeta+d')
        await page.keyboard.press('ControlOrMeta+d')
        await page.keyboard.insertText('MULTI-EDIT')
      }, 180)
      metrics.multiCursor = summarize(sample)
    }
    if (cfg.actions.includes('decide')) {
      const state = (await host.app.inject({ method: 'GET', url: `/api/projects/${projectId}/review`, headers: { cookie } })).json()
      const id = state.changes?.[0]?.id
      assert.ok(id, 'expected a revision to accept')
      if (id) {
        await page.evaluate(() => (globalThis as any).__benchBegin('decide-accept'))
        const accepted = await host.app.inject({ method: 'POST', url: `/api/projects/${projectId}/review/changes/accept`, headers: { cookie }, payload: { docId, ids: [id] } })
        await page.waitForTimeout(250)
        const acceptSample = await page.evaluate(() => (globalThis as any).__benchFlush())
        metrics.accept = summarize(acceptSample)
        assert.equal(accepted.statusCode, 200)
        const undoId = accepted.json().undoId
        assert.ok(undoId)
        if (undoId) {
          await page.evaluate(() => (globalThis as any).__benchBegin('decide-undo'))
          const undo = await host.app.inject({ method: 'POST', url: `/api/projects/${projectId}/review/changes/undo`, headers: { cookie }, payload: { undoId } })
          assert.ok(undo.statusCode < 300)
          await page.waitForTimeout(250)
          const undoSample = await page.evaluate(() => (globalThis as any).__benchFlush())
          metrics.undo = summarize(undoSample)
        }
      }
    }
    if (cfg.actions.includes('ime')) {
      const cdp = await context.newCDPSession(page)
      const sample = await act('ime', async () => {
        await cdp.send('Input.imeSetComposition', { text: 'ni', selectionStart: 2, selectionEnd: 2 })
        await cdp.send('Input.imeSetComposition', { text: '你好', selectionStart: 2, selectionEnd: 2 })
        await cdp.send('Input.insertText', { text: '你好' })
      }, 200)
      metrics.ime = summarize(sample)
      await cdp.detach()
    }
    if (cfg.actions.includes('remote')) {
      const doc = new Y.Doc()
      const provider = new HocuspocusProvider({ url: base.replace(/^http/, 'ws') + '/api/collab', name: `${projectId}/${docId}`, document: doc, token: cookie })
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('remote sync timeout')), 10000)
        provider.on('synced', () => { clearTimeout(timer); resolve() })
      })
      const ytext = doc.getText(TEXT_KEY)
      await page.evaluate(() => (globalThis as any).__benchFlush())
      const remoteSamples: number[] = []
      for (let i = 0; i < 8; i++) {
        const token = `REMOTE-${i}`
        const started = Date.now()
        doc.transact(() => ytext.insert(0, `% ${token}\n`))
        await page.waitForFunction(t => (globalThis as any).document.querySelector('.cm-content')?.textContent?.includes(t), token)
        remoteSamples.push(Date.now() - started)
        await page.waitForTimeout(30)
      }
      provider.destroy()
      doc.destroy()
      metrics.remote = { samples: remoteSamples.length, p50: median(remoteSamples), p95: p95(remoteSamples), max: max(remoteSamples), note: 'Node edit to browser DOM, 1ms clock / waitForFunction polling' }
    }
    // Run last so cursor and multi-selection tests still have the full document.
    const conn = await host.collab.hocuspocus.openDirectConnection(projectId + '/' + docId)
    const ytext = conn.document!.getText(TEXT_KEY)
    let final
    try {
      if (cfg.actions.includes('selectAllReplace')) {
        await page.locator('.cm-content').focus()
        await page.keyboard.press('ControlOrMeta+a')
        await page.waitForTimeout(250)
        const sample = await act('beforeinput', () => page.keyboard.insertText('Replacement'), 500)
        metrics.selectAllReplace = summarize(sample)
        const deadline = Date.now() + 5000
        while (ytext.toString() !== 'Replacement' && Date.now() < deadline) await page.waitForTimeout(50)
        assert.equal(ytext.length, 'Replacement'.length, 'incomplete full-document replacement')
        assert.equal(ytext.toString(), 'Replacement')
        assert.ok(sample.raf.length, 'missing replacement frame')
      }
      final = { textLength: ytext.length, cards: await page.locator('[data-review-list] [data-focused]').count() }
    } finally {
      await conn.disconnect()
    }
    return { label: cfg.label, config: { size: cfg.size, count: cfg.count, kind: cfg.kind, tracking: cfg.tracking, panelOpen: cfg.panelOpen }, initial: { changes, threads, initialLength, initialCards }, metrics, final, pageErrors }
  } finally {
    await page.close()
  }
}

// The per-action runner above flushes directly; keep a small helper to format flushed samples.
function summarize(sample: any) {
  if (!sample) return null
  return {
    samples: sample.dom.length, frames: sample.raf.length,
    domP50: median(sample.dom),
    domP95: p95(sample.dom),
    rafP50: median(sample.raf),
    rafP95: p95(sample.raf),
    longTasks: sample.longs.length,
    longTaskTotalMs: sample.longs.length ? +sample.longs.reduce((a: number, b: number) => a + b, 0).toFixed(2) : 0,
    longTaskMaxMs: max(sample.longs),
    kinds: sample.kinds,
  }
}

const host = await createBenchmarkApp()
const base = await host.app.listen({ host: '127.0.0.1', port: 0 })
const setup = await host.app.inject({ method: 'POST', url: '/api/setup', payload: { name: 'Author', email: 'author@example.test', password: 'Correct-horse-1' } })
if (setup.statusCode !== 200 && setup.statusCode !== 201) throw new Error(`setup failed: ${setup.body}`)
const cookie = cookieFrom(setup)
const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 1500, height: 950 }, locale: 'en-US' })
context.setDefaultTimeout(15000)
await context.addCookies(cookie.split('; ').map(pair => ({ url: base, name: pair.slice(0, pair.indexOf('=')), value: pair.slice(pair.indexOf('=') + 1) })))
const results: any[] = []
const actions = ['type', 'typeBurst', 'delete', 'replace', 'paste', 'selectAllReplace', 'cursor']
const scenarios: Array<{ size: number; count: number; kind: ChangeKind; tracking: boolean; panelOpen: boolean; actions: string[]; label: string }> = []
if (process.argv.includes('--cards')) {
  for (const kind of ['comments', 'mixed', 'insert'] as const) {
    const count = kind === 'comments' ? 500 : 1000
    scenarios.push({ size: 100 * 1024, count, kind, tracking: true, panelOpen: true, actions: ['type'], label: kind + '-' + count })
  }
  scenarios.push({ size: 1024 * 1024, count: 1000, kind: 'mixed', tracking: true, panelOpen: true, actions: ['type', 'selectAllReplace'], label: '1MiB-replace' })
} else if (quick) {
  for (const count of [0, 500, 1000]) for (const panelOpen of [false, true]) {
    scenarios.push({ size: 100 * 1024, count, kind: 'mixed', tracking: true, panelOpen, actions: ['type', 'selectAllReplace', 'cursor'], label: `100KB-${count}-mixed-track-panel${panelOpen ? 'open' : 'closed'}` })
  }
} else if (coverage) {
  for (const size of [10 * 1024, 100 * 1024, 500 * 1024, 1024 * 1024]) {
    for (const count of [0, 100, 500, 1000]) {
      for (const panelOpen of [false, true]) {
        scenarios.push({ size, count, kind: 'mixed', tracking: true, panelOpen, actions: ['type', 'selectAllReplace', 'cursor'], label: `${size / 1024}KB-${count}-mixed-track-panel${panelOpen ? 'open' : 'closed'}` })
      }
    }
  }
  scenarios.push({ size: 100 * 1024, count: 1000, kind: 'mixed', tracking: false, panelOpen: false, actions: ['type', 'replace', 'paste', 'selectAllReplace', 'cursor', 'multi'], label: '100KB-1000-mixed-ordinary-actions' })
  scenarios.push({ size: 100 * 1024, count: 500, kind: 'comments', tracking: true, panelOpen: true, actions: ['type', 'cursor'], label: '100KB-500-comments-track-panelopen' })
  scenarios.push({ size: 100 * 1024, count: 500, kind: 'insert', tracking: true, panelOpen: true, actions: ['decide', 'ime', 'multi', 'remote'], label: '100KB-500-insert-decide-ime-multi-remote' })
} else {
  for (const size of [10 * 1024, 100 * 1024, 500 * 1024, 1024 * 1024]) {
    for (const count of [0, 100, 500, 1000]) {
      for (const kind of ['insert', 'delete', 'mixed'] as ChangeKind[]) {
        if (count === 0 && kind !== 'insert') continue
        for (const panelOpen of [false, true]) {
          scenarios.push({
            size, count, kind, tracking: true, panelOpen,
            actions: count === 0 ? ['type', 'paste'] : ['type', 'delete', 'replace', 'paste', 'selectAllReplace', 'cursor'],
            label: `${size / 1024}KB-${count}-${kind}-track-panel${panelOpen ? 'open' : 'closed'}`,
          })
        }
      }
    }
  }
  scenarios.push({ size: 100 * 1024, count: 1000, kind: 'mixed', tracking: false, panelOpen: false, actions, label: '100KB-1000-mixed-ordinary-panelclosed' })
  scenarios.push({ size: 100 * 1024, count: 500, kind: 'comments', tracking: true, panelOpen: true, actions: ['type', 'cursor'], label: '100KB-500-comments-track-panelopen' })
  scenarios.push({ size: 100 * 1024, count: 500, kind: 'mixed', tracking: true, panelOpen: true, actions: ['decide', 'ime'], label: '100KB-500-mixed-decide-ime' })
}
try {
  for (const s of scenarios) {
    const r = await runScenario(browser, context, host, cookie, base, s)
    results.push(r)
    if (r.pageErrors.length) process.exitCode = 1
    console.error(`done ${r.label} actions=${Object.keys(r.metrics).length} errors=${r.pageErrors.length}`)
  }
} catch (e) {
  console.error(e)
  process.exitCode = 1
} finally {
  await browser.close()
  await host[Symbol.asyncDispose]()
}
const output = JSON.stringify({ results, scenarios: scenarios.length }, null, 2)
if (outFile) await fs.writeFile(outFile, output)
console.log(JSON.stringify({ scenarios: scenarios.length, results: results.length, outFile: outFile ?? null }))
