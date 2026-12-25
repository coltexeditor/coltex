// Browser offline/online, multi-tab, refresh and network-flapping validation
// using the production web build and in-process real server/Postgres/Yjs.
process.env.WEB_DIST = 'apps/web/dist'
process.env.TEST_DB ??= 'coltex_browser_resilience_test'
import fs from 'node:fs/promises'
import * as Y from 'yjs'
import { DocService } from '../../src/collab/docs.ts'
import { chromium } from 'playwright'
import { addMember, createProject, inviteUser, jarCookie, json, parseFlags, setupAdmin, sleep, valEnv, waitFor } from './lib.ts'

const { flags } = parseFlags()
const outFile = flags.out ?? '/tmp/coltex-validation-browser-resilience.json'
const include5min = flags['include-5min'] === 'true'
const report: any = { startedAt: new Date().toISOString(), checks: [], sections: {}, errors: [] }
const check = (name: string, ok: boolean, detail: any = {}) => {
  report.checks.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${JSON.stringify(detail).slice(0, 1200)}`)
}
const socketWrapper = `
;(() => {
  const Orig = window.WebSocket
  const list = new Set()
  function Wrapped(...args) {
    const ws = new Orig(...args)
    list.add(ws)
    ws.addEventListener('close', () => list.delete(ws))
    return ws
  }
  Wrapped.prototype = Orig.prototype
  Object.setPrototypeOf(Wrapped, Orig)
  Wrapped.CONNECTING = 0; Wrapped.OPEN = 1; Wrapped.CLOSING = 2; Wrapped.CLOSED = 3
  window.WebSocket = Wrapped
  window.__closeSockets = () => { for (const ws of [...list]) { try { ws.close() } catch {} } }
})()
`

async function main() {
  const { createTestApp, cookieFrom } = await import('../../test/helpers.ts')
  const host = await createTestApp()
  let browser: any
  try {
    const base = await host.app.listen({ host: '127.0.0.1', port: 0 })
    const env = valEnv({ base, httpPort: Number(new URL(base).port) })
    const admin = await setupAdmin(env)
    const runId = Date.now()
    const owner = await inviteUser(env, admin, `br-owner+${runId}@validation.test`, 'Correct-horse-2', { name: 'Owner' })
    const editor = await inviteUser(env, admin, `br-editor+${runId}@validation.test`, 'Correct-horse-3', { name: 'Editor' })
    const projectId = await createProject(env, owner.jar, 'BrowserResilience ' + runId, { 'main.tex': '\\documentclass{article}\n\\begin{document}\nInitial.\n\\end{document}\n' })
    await addMember(env, owner, projectId, editor, 'editor')
    browser = await chromium.launch()
    const newContext = async (user: any) => {
      const context = await browser.newContext({ viewport: { width: 1500, height: 950 }, locale: 'en-US' })
      context.setDefaultTimeout(15_000)
      await context.addCookies(jarCookie(user.jar).split('; ').map((pair: string) => ({ url: base, name: pair.slice(0, pair.indexOf('=')), value: pair.slice(pair.indexOf('=') + 1) })))
      await context.addInitScript(socketWrapper)
      return context
    }
    const ownerContext = await newContext(owner)
    const editorContext = await newContext(editor)
    const pageErrors: string[] = []
    const receipts: string[] = []
    const trackPage = (page: any) => {
      page.on('pageerror', (e: any) => pageErrors.push(String(e.message)))
      page.on('websocket', (ws: any) => {
        for (const event of ['framesent', 'framereceived']) ws.on(event, ({ payload }: any) => {
          const matched = String(payload).match(/coltex\/(watch|flush|saved|failed):[0-9]+/)
          if (matched) receipts.push(event + ' ' + matched[0])
        })
      })
    }
    report.sections.receipts = receipts
    const openPage = async (context: any) => {
      const page = await context.newPage()
      trackPage(page)
      await page.goto(`${base}/#/project/${projectId}`)
      await page.locator('.cm-content').first().waitFor()
      await page.getByText('Saved', { exact: true }).waitFor({ timeout: 10_000 })
      await sleep(300)
      return page
    }
    const append = async (page: any, marker: string) => {
      const source = page.locator('.cm-content').first()
      await source.click()
      await page.keyboard.press('ControlOrMeta+End')
      await page.keyboard.insertText(`% ${marker}\n`)
    }
    const contentViaSources = async () => {
      const res = await json<any>(env, owner.jar, 'GET', `/projects/${projectId}/sources?include=tex`)
      return res.files?.find((f: any) => f.path === 'main.tex')?.content ?? ''
    }
    const countOf = (text: string, marker: string) => text.split(marker).length - 1
    const disk = async () => (await host.store.readFile(projectId, 'main.tex')).toString()
    const docs = new DocService(host.db)
    const persisted = async () => {
      const id = await docs.findId(projectId, 'main.tex')
      const state = id && (await docs.get(id))?.state
      if (!state) return null
      const doc = new Y.Doc()
      try {
        Y.applyUpdate(doc, state)
        return doc.getText('content').toString()
      } finally { doc.destroy() }
    }
    // Keep the editor connected while writes fail, then recover without another keystroke.
    const probe = await openPage(ownerContext)
    const initialDisk = await disk()
    const write = host.store.writeFile
    try {
      host.store.writeFile = async () => { throw Object.assign(new Error('Read only'), { code: 'EROFS' }) }
      await append(probe, 'RECOVERY_PROBE')
      await probe.getByText('Save failed · retrying', { exact: true }).waitFor()
      await probe.getByText('Server storage is read-only.', { exact: true }).waitFor()
      const notSaved = !await probe.getByText('Saved', { exact: true }).isVisible() && await disk() === initialDisk
      host.store.writeFile = write
      await probe.getByText('Saved', { exact: true }).waitFor()
      const saved = await disk()
      check('failed receipt remains visible until automatic retry commits both stores',
        notSaved && countOf(saved, 'RECOVERY_PROBE') === 1 && saved === await persisted())
      host.store.writeFile = async () => { throw Object.assign(new Error('No space'), { code: 'ENOSPC' }) }
      await append(probe, 'FULL_论文_é')
      await probe.getByText('Server storage is full.', { exact: true }).waitFor()
      await probe.getByText('How to protect your work').click()
      await probe.getByText(/The copy excludes comments/).waitFor()
      const download = probe.waitForEvent('download')
      await probe.getByRole('button', { name: 'Download copy' }).click()
      const file = await download
      const text = await fs.readFile(await file.path(), 'utf8')
      const expected = saved + '% FULL_论文_é\n'
      check('local UTF-8 download contains the entire unsaved text and does not report success',
        file.suggestedFilename() === 'unsaved-main.tex' && text === expected && await disk() === saved &&
        saved === await persisted() && !await probe.getByText('Saved', { exact: true }).isVisible())
      const sent = receipts.length
      // Keep the fault active until the user requests a flush. Otherwise
      // automatic retry can dismiss the button while Playwright is clicking it.
      await probe.getByRole('button', { name: 'Try again', exact: true }).click()
      await waitFor(() => receipts.slice(sent).some(v => v.startsWith('framesent coltex/flush:')),
        'manual flush sent', { timeoutMs: 5000, intervalMs: 10 })
      host.store.writeFile = write
      await probe.getByText('Saved', { exact: true }).waitFor()
      check('manual retry requests a flush and recovery clears the warning',
        receipts.slice(sent).some(v => v.includes('coltex/flush:')) && await disk() === expected &&
        expected === await persisted() && !await probe.getByText('Server storage is full.').isVisible())
    } finally {
      host.store.writeFile = write
      await probe.close()
    }
    const offlineRounds: any[] = []
    const durations = include5min ? [5, 30, 300] : [5, 30]
    for (const seconds of durations) {
      const initial = await contentViaSources()
      const ownerPage = await openPage(ownerContext)
      const editorPage = await openPage(editorContext)
      const tag = `${seconds}s_${Date.now()}`
      const ownerMarker = `OWNER_OFFLINE_${tag}`
      const editorMarker = `EDITOR_ONLINE_${tag}`
      await ownerContext.setOffline(true)
      await ownerPage.evaluate(() => { const g = globalThis as any; g.__closeSockets?.() })
      await ownerPage.getByText('Offline · reconnecting').waitFor({ timeout: 5000 })
      await append(editorPage, editorMarker)
      await append(ownerPage, ownerMarker)
      const duringText = await disk()
      const offlineDurationStart = Date.now()
      await sleep(seconds * 1000)
      const actualOfflineMs = Date.now() - offlineDurationStart
      // Check the editor's update reached the shared file while the owner was offline.
      const onlineWhileOffline = (await disk()).includes(editorMarker)
      await ownerContext.setOffline(false)
      const reconnectStart = performance.now()
      await ownerPage.getByText('Saved', { exact: true }).waitFor({ timeout: 15_000 }).catch(async (err: unknown) => {
        report.sections.lastStatus = (await ownerPage.locator('header').first().innerText()).slice(0, 120)
        throw err
      })
      await waitFor(async () => {
        const t = await contentViaSources()
        return t.includes(ownerMarker) && t.includes(editorMarker)
      }, 'offline merge on server', { timeoutMs: 15_000, intervalMs: 100 })
      const reconnectMs = Math.round(performance.now() - reconnectStart)
      await waitFor(() => ownerPage.locator('.cm-content').first().evaluate((el: any, m: string) => el.textContent.includes(m), editorMarker), 'owner page has editor marker', { timeoutMs: 10_000, intervalMs: 100 })
      await waitFor(() => editorPage.locator('.cm-content').first().evaluate((el: any, m: string) => el.textContent.includes(m), ownerMarker), 'editor page has owner marker', { timeoutMs: 10_000, intervalMs: 100 })
      await sleep(600)
      const finalText = await contentViaSources()
      const diskText = await disk()
      const result = {
        bodyPreserved: finalText.replace('% ' + ownerMarker + '\n', '').replace('% ' + editorMarker + '\n', '') === initial,
        requestedOfflineSeconds: seconds, actualOfflineMs, reconnectMs,
        editorSavedWhileOwnerOffline: onlineWhileOffline,
        ownerMarkerCount: countOf(finalText, ownerMarker), editorMarkerCount: countOf(finalText, editorMarker),
        diskMatchesSources: diskText === finalText && await persisted() === finalText && !duringText.includes(ownerMarker),
        ownerPageHasBoth: await ownerPage.locator('.cm-content').first().evaluate((el: any, [a, b]: string[]) => el.textContent.includes(a) && el.textContent.includes(b), [ownerMarker, editorMarker]),
        editorPageHasBoth: await editorPage.locator('.cm-content').first().evaluate((el: any, [a, b]: string[]) => el.textContent.includes(a) && el.textContent.includes(b), [ownerMarker, editorMarker]),
      }
      offlineRounds.push(result)
      await ownerPage.close(); await editorPage.close()
    }
    report.sections.offline = offlineRounds
    check('offline 5s/30s multi-user editing reconnects and merges with no loss/duplication', offlineRounds.length === durations.length && offlineRounds.every(r => r.actualOfflineMs >= r.requestedOfflineSeconds * 1000 - 1 && r.bodyPreserved && r.editorSavedWhileOwnerOffline && r.ownerMarkerCount === 1 && r.editorMarkerCount === 1 && r.diskMatchesSources && r.ownerPageHasBoth && r.editorPageHasBoth), offlineRounds)

    // Network flapping: 3 short offline/online cycles with edits on both sides.
    const flapOwner = await openPage(ownerContext)
    const flapEditor = await openPage(editorContext)
    const flap: any[] = []
    for (let i = 0; i < 3; i++) {
      const o = `FLAP_OWNER_${i}_${Date.now()}`
      const e = `FLAP_EDITOR_${i}_${Date.now()}`
      await ownerContext.setOffline(true)
      await flapOwner.evaluate(() => { const g = globalThis as any; g.__closeSockets?.() })
      await append(flapEditor, e)
      await append(flapOwner, o)
      await sleep(1000)
      await ownerContext.setOffline(false)
      await flapOwner.getByText('Saved', { exact: true }).waitFor({ timeout: 15_000 })
      await sleep(500)
      const t = await contentViaSources()
      flap.push({ cycle: i, ownerMarker: o, editorMarker: e, ownerCount: countOf(t, o), editorCount: countOf(t, e) })
    }
    const flapText = await contentViaSources()
    report.sections.flapping = { cycles: flap, finalNoMarkerLost: flap.every(f => countOf(flapText, f.ownerMarker) === 1 && countOf(flapText, f.editorMarker) === 1), length: flapText.length }
    check('repeated 1s offline/online flapping applies every update exactly once', report.sections.flapping.finalNoMarkerLost, report.sections.flapping)
    await flapOwner.close(); await flapEditor.close()

    // Multi-tab same user + refresh/close/reopen.
    const tabA = await openPage(ownerContext)
    const tabB = await openPage(ownerContext)
    const tabMarkerA = `TAB_A_${Date.now()}`
    const tabMarkerB = `TAB_B_${Date.now()}`
    await append(tabA, tabMarkerA)
    await waitFor(() => tabB.locator('.cm-content').first().evaluate((el: any, m: string) => el.textContent.includes(m), tabMarkerA), 'tab B sees A', { timeoutMs: 10_000, intervalMs: 100 })
    await append(tabB, tabMarkerB)
    await waitFor(() => tabA.locator('.cm-content').first().evaluate((el: any, m: string) => el.textContent.includes(m), tabMarkerB), 'tab A sees B', { timeoutMs: 10_000, intervalMs: 100 })
    const markersInTab = async (page: any) => {
      const text = await page.locator('.cm-content').first().textContent()
      return { a: countOf(text, tabMarkerA), b: countOf(text, tabMarkerB) }
    }
    const a = await markersInTab(tabA), b = await markersInTab(tabB)
    await tabA.reload()
    await tabA.locator('.cm-content').first().waitFor()
    await waitFor(() => tabA.locator('.cm-content').first().evaluate((el: any, [a, b]: string[]) => el.textContent.includes(a) && el.textContent.includes(b), [tabMarkerA, tabMarkerB]), 'tab A after reload has both', { timeoutMs: 10_000, intervalMs: 100 })
    await tabB.close()
    const reopened = await openPage(ownerContext)
    const tabText = await contentViaSources()
    const reopenedHasBoth = await reopened.locator('.cm-content').first().evaluate((el: any, [a, b]: string[]) => el.textContent.includes(a) && el.textContent.includes(b), [tabMarkerA, tabMarkerB])
    report.sections.multiTab = { tabACountA: a.a, tabACountB: a.b, tabBCountA: b.a, tabBCountB: b.b, reloadHasBoth: true, reopenedHasBoth, diskMatchesSources: await disk() === tabText && await persisted() === tabText && countOf(tabText, tabMarkerA) === 1 && countOf(tabText, tabMarkerB) === 1 }
    check('two tabs of the same user merge edits and survive refresh/close/reopen', report.sections.multiTab.tabACountA === 1 && report.sections.multiTab.tabACountB === 1 && report.sections.multiTab.tabBCountA === 1 && report.sections.multiTab.tabBCountB === 1 && reopenedHasBoth && report.sections.multiTab.diskMatchesSources, report.sections.multiTab)
    await tabA.close(); await reopened.close()
    report.sections.pageErrors = pageErrors
    check('no page errors during browser resilience scenarios', pageErrors.length === 0, pageErrors)
    await ownerContext.close(); await editorContext.close()
  } catch (err) {
    report.errors.push(String((err as Error).stack ?? err))
    console.error('ERROR', err)
  } finally {
    await browser?.close().catch(() => {})
    await host.close().catch(() => {})
    report.finishedAt = new Date().toISOString()
    report.ok = report.errors.length === 0 && report.checks.every((c: any) => c.ok)
    await fs.writeFile(outFile, JSON.stringify(report, null, 2))
    console.log(JSON.stringify({ ok: report.ok, outFile, checks: report.checks.length, failed: report.checks.filter((c: any) => !c.ok).map((c: any) => c.name), errors: report.errors.length }))
    setTimeout(() => process.exit(report.ok ? 0 : 1), 50).unref()
    process.exit(report.ok ? 0 : 1)
  }
}

await main()
