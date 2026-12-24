// Investigate Chromium/Playwright keyboard.insertText vs ClipboardEvent paste
// for 1800-line text, separating automation interface, CodeMirror input path,
// document size, track changes and Review panel rendering.
process.env.WEB_DIST = 'apps/web/dist'
process.env.TEST_DB ??= 'coltex_inserttext_test'
import fs from 'node:fs/promises'
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright'
import { parseFlags, sleep } from './lib.ts'

const { flags } = parseFlags()
const outFile = flags.out ?? '/tmp/coltex-validation-inserttext.json'
const report: any = { startedAt: new Date().toISOString(), cases: [], errors: [] }

async function main() {
  const { createTestApp, cookieFrom } = await import('../../test/helpers.ts')
  const host = await createTestApp()
  try {
    const base = await host.app.listen({ host: '127.0.0.1', port: 0 })
    const setup = await host.app.inject({ method: 'POST', url: '/api/setup', payload: { name: 'InsertText', email: 'inserttext@example.test', password: 'Correct-horse-1' } })
    const cookie = cookieFrom(setup)
    const jsCookie = cookie.split('; ').map(pair => ({ url: base, name: pair.slice(0, pair.indexOf('=')), value: pair.slice(pair.indexOf('=') + 1) }))
    const createProject = async (name: string, text: string) => {
      const res = await host.app.inject({ method: 'POST', url: '/api/projects', headers: { cookie }, payload: { name } })
      const id = res.json().id as string
      await host.app.inject({ method: 'PUT', url: `/api/projects/${id}/files/main.tex`, headers: { cookie, 'content-type': 'text/plain' }, payload: text })
      return id
    }
    const longOriginal = 'x'.repeat(2047) + '😀' + '中文 text\n'.repeat(2500) + 'last line'
    const replacement = 'updated text\n'.repeat(1800) + 'final characters'
    const browser = await chromium.launch()
    try {
      const runCase = async (name: string, opts: { projectId?: string; long?: boolean; tracking?: boolean; reviewOpen?: boolean; paste?: boolean; textarea?: boolean; clipboard?: boolean; lineCount?: number }) => {
        const context = await browser.newContext({ viewport: { width: 1500, height: 950 }, locale: 'en-US', permissions: ['clipboard-read', 'clipboard-write'] })
        context.setDefaultTimeout(15_000)
        await context.addCookies(jsCookie)
        const page = await context.newPage()
        const pageErrors: string[] = []
        page.on('pageerror', e => pageErrors.push(String(e.message)))
        await page.addInitScript(`window.__longTasks = []; try { new PerformanceObserver(list => { for (const e of list.getEntries()) window.__longTasks.push({ start: e.startTime, duration: e.duration }) }).observe({ type: 'longtask', buffered: true }) } catch (e) {}`)
        let started = performance.now()
        const textToInsert = opts.lineCount ? 'updated text\n'.repeat(opts.lineCount) + 'final characters' : replacement
        try {
          if (opts.textarea) {
            await page.setContent('<textarea id="t" style="width:100%;height:100%"></textarea>')
            await page.locator('#t').focus()
            started = performance.now()
            await withTimeout(page.keyboard.insertText(textToInsert), 15_000, name)
          } else {
            opts.projectId = await createProject(name, opts.long ? longOriginal : 'hello world\n')
            if (opts.tracking) {
              const response = await host.app.inject({ method: 'PUT', url: `/api/projects/${opts.projectId}/review/track-changes`, headers: { cookie, 'content-type': 'application/json' }, payload: { everyone: true, users: [] } })
              if (response.statusCode !== 200) throw new Error('Tracking setup failed')
            }
            await page.goto(`${base}/#/project/${opts.projectId}`)
            const source = page.locator('.cm-content').first()
            await source.waitFor()
            if (opts.reviewOpen) {
              await page.getByRole('button', { name: 'Review', exact: true }).click()
              await page.locator('[data-review-list]').waitFor()
            }
            await source.click()
            await page.keyboard.press('ControlOrMeta+a')
            started = performance.now()
            if (opts.clipboard) {
              await page.evaluate(async (text: string) => { await (globalThis as any).navigator.clipboard.writeText(text) }, textToInsert)
              await withTimeout(page.keyboard.press('ControlOrMeta+V'), 15_000, name)
            } else if (opts.paste) {
              await source.evaluate((el, text) => {
                const view = el.ownerDocument.defaultView!
                const data = new view.DataTransfer()
                data.setData('text/plain', text)
                el.dispatchEvent(new view.ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
              }, textToInsert)
            } else {
              await withTimeout(page.keyboard.insertText(textToInsert), 15_000, name)
            }
          }
          const opMs = Math.round(performance.now() - started)
          // Check responsiveness and resulting document after a short settle.
          const responsive = await withTimeout(page.evaluate('1+1'), 5_000, name + ' responsive').then(() => true, () => false)
          await sleep(500)
          const state = opts.textarea
            ? await page.evaluate(`(() => { const t = document.getElementById('t'); return { length: t.value.length, lines: t.value.split('\\n').length } })()`)
            : await page.evaluate(`(() => {
              const el = document.querySelector('.cm-content')
              const tasks = window.__longTasks || []
              return { textLength: el?.textContent?.length ?? 0, hasFinal: el?.textContent?.includes('final characters') ?? false, hasUpdated: el?.textContent?.includes('updated text') ?? false, longTasks: tasks.length, maxLongTask: Math.max(0, ...tasks.map(t => t.duration)) }
            })()`)
          if (!opts.textarea) await page.getByText('Saved', { exact: true }).waitFor()
          const exact = opts.textarea ? await page.locator('#t').inputValue() === textToInsert :
            (await host.store.readFile(opts.projectId!, 'main.tex')).toString() === textToInsert
          report.cases.push({ name, ok: exact && responsive && !pageErrors.length, exact, opMs, responsive, state, pageErrors })
        } catch (err) {
          report.cases.push({ name, ok: false, error: String((err as Error).message ?? err), pageErrors, responsive: await withTimeout(page.evaluate('1+1'), 3000, name + ' responsive after fail').then(() => true, () => false) })
        } finally {
          await Promise.race([context.close().catch(() => {}), sleep(5000)])
        }
      }
      await runCase('textarea-control-1800-lines-insertText', { textarea: true })
      await runCase('small-doc-1800-lines-insertText', { long: false })
      await runCase('long-doc-1800-lines-insertText-review-closed-tracking-off', { long: true })
      await runCase('long-doc-1800-lines-insertText-tracking-on-review-open', { long: true, tracking: true, reviewOpen: true })
      await runCase('long-doc-1800-lines-ClipboardEvent-tracking-on-review-open', { long: true, tracking: true, reviewOpen: true, paste: true })
      await runCase('small-doc-1800-lines-ClipboardEvent', { long: false, paste: true })
      await runCase('small-doc-1800-lines-real-clipboard-CtrlV', { long: false, clipboard: true })
      for (const n of [100, 300, 600, 1200]) await runCase(`small-doc-${n}-lines-insertText`, { long: false, lineCount: n })
    } finally {
      await browser.close()
    }
  } finally {
    await host.close().catch(() => {})
  }
  // Keep the CDP insertText diagnostic separate from user-facing paste.
  const pastes = report.cases.filter((item: any) => /ClipboardEvent|real-clipboard/.test(item.name))
  report.pasteOk = pastes.length === 3 && pastes.every((item: any) => item.ok)
  report.ok = report.pasteOk && report.cases.length === 11 && report.cases.every((item: any) => item.ok)
  report.finishedAt = new Date().toISOString()
  await fs.writeFile(outFile, JSON.stringify(report, null, 2))
  console.log(JSON.stringify({ outFile, cases: report.cases.map((c: any) => ({ name: c.name, ok: c.ok, opMs: c.opMs, responsive: c.responsive, state: c.state, error: c.error })), errors: report.errors }))
  process.exit(report.ok ? 0 : 1)
}

async function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout
  const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`timeout after ${ms}ms: ${what}`)), ms) })
  try { return await Promise.race([promise, timeout]) } finally { clearTimeout(timer!) }
}

await main()
