// Run with local PostgreSQL and Chromium (pnpm exec playwright install chromium).
// The production web build uses the server test harness and its own database.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright'

process.env.WEB_DIST = 'apps/web/dist'
process.env.TEST_DB ??= 'coltex_browser_test'
const { createTestApp, cookieFrom } = await import('../apps/server/test/helpers.ts')
let host: Awaited<ReturnType<typeof createTestApp>>
let browser: Browser
let context: BrowserContext
let url: string
const errors: string[] = []

before(async () => {
  host = await createTestApp()
  const base = await host.app.listen({ host: '127.0.0.1', port: 0 })
  browser = await chromium.launch()
  context = await browser.newContext({ viewport: { width: 1500, height: 950 }, locale: 'en-US' })
  context.setDefaultTimeout(10_000)
  context.on('page', page => page.on('pageerror', error => errors.push(error.message)))
  const setup = await host.app.inject({ method: 'POST', url: '/api/setup', payload: {
    name: 'Author', email: 'author@example.test', password: 'Correct-horse-1',
  } })
  const cookie = cookieFrom(setup)
  await context.addCookies(cookie.split('; ').map(pair => ({
    url: base, name: pair.slice(0, pair.indexOf('=')), value: pair.slice(pair.indexOf('=') + 1),
  })))
  const created = await host.app.inject({ method: 'POST', url: '/api/projects', headers: { cookie }, payload: { name: 'Article' } })
  assert.equal(created.statusCode, 201)
  const { id } = created.json()
  url = `${base}/#/project/${id}`
  const write = await host.app.inject({
    method: 'PUT', url: `/api/projects/${id}/files/chapter.tex`,
    headers: { cookie, 'content-type': 'text/plain' }, payload: 'First line\nSecond line\nThird line\n',
  })
  assert.equal(write.statusCode, 204)
  const page = await context.newPage()
  await page.setContent('<p>Title</p><p style="break-before: page">Second page</p><p style="break-before: page">Last page</p>')
  const pdf = await page.pdf()
  await page.close()
  host.compiler.wait = async job => {
    const out = path.join(host.outputsDir, job.projectId, job.buildId)
    await fs.mkdir(out, { recursive: true })
    await fs.writeFile(path.join(out, 'output.pdf'), pdf)
  }
  host.compiler.result = job => ({
    buildId: job.buildId, status: 'success', durationMs: 20, outputFiles: ['output.pdf'],
    diagnostics: [{ level: 'warning', source: 'latex', raw: 'test', message: 'Test warning', file: 'chapter.tex', line: 2 }],
  })
})

after(async () => {
  await browser?.close()
  await host?.close()
  assert.deepEqual(errors, [])
})

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const active = (page: Page, path: string) => page.locator(`button[title="${path}"][aria-pressed=true]`)

async function editor() {
  const page = await context.newPage()
  await page.goto(url)
  await page.locator('.cm-content').first().waitFor()
  await button(page, 'Find in PDF').waitFor()
  return page
}

async function detach(page: Page) {
  await button(page, 'View').click()
  const popup = page.waitForEvent('popup')
  await page.getByText('Open the PDF in a new window', { exact: true }).click()
  const pdf = await popup
  await button(pdf, 'Find in PDF').waitFor()
  await button(page, 'Show the PDF here').waitFor()
  return pdf
}

test('each PDF controls only the editor that opened it, including across reloads and close', async () => {
  const a = await editor()
  const b = await editor()
  const first = await detach(a)
  assert.ok(await button(b, 'View').isVisible())
  const second = await detach(b)
  const before = host.compileJobs.length
  const compiled = a.waitForResponse(res => res.url().endsWith('/compile'))
  await button(first, 'Recompile').click()
  assert.ok((await compiled).ok())
  await button(first, 'Logs').click()
  await button(first, 'chapter.tex:2').click()
  await active(a, 'chapter.tex').waitFor()
  assert.ok(await active(b, 'main.tex').isVisible())
  assert.equal(host.compileJobs.length, before + 1)

  await first.reload()
  await button(first, 'Find in PDF').waitFor()
  await a.reload()
  await button(a, 'Show the PDF here').waitFor()
  const synced = a.waitForResponse(res => res.url().includes('/synctex/pdf'))
  await button(first, 'Go to PDF').click()
  assert.ok((await synced).ok())
  await first.locator('.coltex-synctex-highlight').first().waitFor({ state: 'attached' })
  assert.equal(await second.locator('.coltex-synctex-highlight').count(), 0)
  await button(a, 'Show the PDF here').click()
  await button(a, 'View').waitFor()
  assert.ok(await button(b, 'Show the PDF here').isVisible())
  await second.close()
  await button(b, 'View').waitFor()
  await b.close()
  assert.ok(await button(a, 'View').isVisible())
  await a.close()
})

test('quick open jumps to a file and line, and commands run from the keyboard', async () => {
  const page = await editor()
  const field = page.getByRole('dialog').getByRole('combobox')
  const go = async (query: string, name: string) => {
    await page.keyboard.press('ControlOrMeta+p')
    await field.fill(query)
    await page.getByRole('option', { name: new RegExp(name) }).first().waitFor()
    await field.press('Enter')
    await field.waitFor({ state: 'hidden' })
  }
  await go('chapter.tex:2', 'chapter.tex')
  await active(page, 'chapter.tex').waitFor()
  const currentLine = page.locator('.cm-activeLine')
  await currentLine.filter({ hasText: 'Second line' }).waitFor()
  await go(':3', 'chapter.tex')
  await currentLine.filter({ hasText: 'Third line' }).waitFor()
  await page.locator('.cm-content').first().focus()
  const sync = page.waitForResponse(res => res.url().includes('/synctex/pdf'))
  await page.keyboard.press('ControlOrMeta+Alt+j')
  const target = new URL((await sync).url()).searchParams
  assert.equal(target.get('file'), 'chapter.tex')
  assert.equal(target.get('line'), '3')
  await page.keyboard.press('ControlOrMeta+k')
  await field.pressSequentially('recompile')
  assert.equal(await field.inputValue(), '>recompile')
  const response = page.waitForResponse(res => res.url().endsWith('/compile'))
  await field.press('Enter')
  assert.equal((await response).request().postDataJSON().clean, false)
  await go('>keyboard', 'Keyboard shortcuts')
  await page.getByRole('dialog', { name: 'Keyboard shortcuts' }).waitFor()
  await page.keyboard.press('Escape')
  await page.close()
})

test('compact quick open finds translated commands and keeps focus inside dialogs', async () => {
  const page = await context.newPage()
  await page.addInitScript(() => localStorage.setItem('coltex:locale', 'zh-CN'))
  await page.setViewportSize({ width: 360, height: 720 })
  await page.goto(url)
  await page.locator('.cm-content').first().waitFor()
  await button(page, '打开文件').click()
  const dialog = page.getByRole('dialog')
  const input = dialog.getByRole('combobox')
  await dialog.getByRole('button', { name: /命令面板/ }).click()
  await input.fill('>字数')
  await dialog.getByRole('option', { name: '字数统计' }).waitFor()
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth))
  await input.press('Enter')
  await page.getByRole('dialog', { name: /字数统计/ }).waitFor()
  await page.evaluate(() => localStorage.removeItem('coltex:locale'))
  await page.keyboard.press('Escape')
  await page.close()
})

test('two-page PDF layout advances a spread, survives recompile and stays local to each viewer', async () => {
  const page = await editor()
  const mode = async (view: Page, checked: boolean) => {
    await view.getByRole('button', { name: /^\d+%$/ }).click()
    const item = view.getByRole('menuitemcheckbox', { name: 'Two pages side by side' })
    assert.equal(await item.getAttribute('aria-checked'), String(checked))
    await item.click()
  }
  await mode(page, false)
  const spread = page.locator('.pdfViewer .spread')
  await spread.first().locator('.page').nth(1).waitFor()
  assert.equal(await spread.count(), 2)
  const first = await spread.first().locator('.page').first().boundingBox()
  const second = await spread.first().locator('.page').last().boundingBox()
  assert.ok(first && second && first.y === second.y && first.x + first.width < second.x)
  assert.ok(second.x + second.width <= page.viewportSize()!.width)
  const number = page.getByRole('textbox', { name: 'Page number' })
  const offset = () => page.locator('.pdfViewer').evaluate(el => el.parentElement!.scrollTop)
  // First the whole document fits, then the last page needs scrolling.
  for (const height of [950, 590]) {
    await page.setViewportSize({ width: 1500, height })
    await button(page, 'Next page').click()
    await page.locator('input[value="3"]').waitFor()
    const top = await offset()
    assert.equal(top > 0, height === 590)
    const oldSpread = await spread.first().elementHandle()
    await button(page, 'Recompile').click()
    await oldSpread.waitForElementState('hidden')
    await spread.nth(1).locator('.page canvas').waitFor()
    await page.locator('input[value="3"]').waitFor()
    assert.equal(await number.inputValue(), '3')
    assert.equal(await offset(), top)
    await button(page, 'Previous page').click()
    await page.locator('input[value="1"]').waitFor()
  }
  const popup = await detach(page)
  assert.equal(await popup.locator('.pdfViewer .spread').count(), 0)
  await mode(popup, false)
  await popup.locator('.pdfViewer .spread').first().waitFor()
  await mode(popup, true)
  await popup.locator('.pdfViewer .spread').first().waitFor({ state: 'detached' })
  await popup.close()
  await button(page, 'View').waitFor()
  assert.equal(await spread.count(), 2)
  await page.close()
})
