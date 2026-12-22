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
    await fs.writeFile(path.join(out, 'output.log'), 'Raw diagnostic text\n')
    await fs.writeFile(path.join(out, 'output.toc'), 'Entry\n'.repeat(99) + 'Final entry\n')
  }
  host.compiler.result = job => ({
    buildId: job.buildId, status: 'success', durationMs: 20, outputFiles: ['output.pdf', 'output.toc', 'output.log'],
    diagnostics: [
      { level: 'warning', source: 'latex', raw: 'test', message: 'Test warning', file: 'chapter.tex', line: 2 },
      { level: 'typesetting', source: 'latex', raw: 'toc', message: 'Overflow', file: 'output.toc', line: 100 },
      { level: 'warning', source: 'latex', raw: 'missing', message: 'Missing', file: 'missing.tex', line: 8 },
    ],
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

test('the log stays in the editor and typing during a build leaves the preview stale', async () => {
  const page = await editor()
  await button(page, 'Raw log').click()
  const raw = page.getByRole('region', { name: 'Raw log' })
  await raw.getByText('Raw diagnostic text').waitFor()
  assert.ok(await raw.getByRole('button', { name: 'Copy', exact: true }).isEnabled())
  await button(page, 'Raw log').click()
  await raw.waitFor({ state: 'hidden' })
  const release = Promise.withResolvers<void>()
  const started = Promise.withResolvers<void>()
  const run = host.compiler.wait
  host.compiler.wait = async job => { started.resolve(); await release.promise; await run(job) }
  try {
    const finished = page.waitForResponse(r => r.url().endsWith('/compile'))
    await button(page, 'Recompile').click()
    await started.promise
    const source = page.locator('.cm-content[contenteditable=true]').first()
    await source.focus()
    await page.keyboard.type('% draft')
    await button(page, 'Preview out of date').waitFor()
    release.resolve()
    await finished
    await button(page, 'Recompile').waitFor()
    await button(page, 'Preview out of date').waitFor()
    await button(page, 'Recompile').click()
    await button(page, 'Compiled').waitFor()
  } finally {
    host.compiler.wait = run
    release.resolve()
    await page.close()
  }
})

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
  await button(first, 'Compiled').click()
  assert.ok(await button(first, 'missing.tex:8').isDisabled())
  await button(first, 'output.toc:100').click()
  await first.getByText('Final entry', { exact: true }).waitFor()
  await button(first, 'Compiled').click()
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
  // Even at phone width the last control must remain inside the toolbar.
  await button(page, '视图').click()
  await page.getByRole('menuitemradio', { name: '仅 PDF' }).waitFor()
  await page.keyboard.press('Escape')
  const view = await button(page, '视图').boundingBox()
  assert.ok(view && view.x + view.width <= page.viewportSize()!.width)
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

test('references locate duplicates and expose only the current build’s bibliography', async t => {
  const page = await context.newPage()
  const id = url.split('/').at(-1)
  const source = [
    '@book{first, title={A book}, doi={10.1234/Test}}',
    '@article{first, title={Same key}}',
    '@article{other, title={Same work}, doi={https://doi.org/10.1234/test}}',
  ].join('\n')
  const res = await page.request.put(new URL(url).origin + '/api/projects/' + id + '/files/library.bib', {
    data: source, headers: { 'content-type': 'text/plain', origin: new URL(url).origin },
  })
  assert.equal(res.status(), 204)
  const bbl = '\\begin{thebibliography}{1}\n\\bibitem{first} A book.\n\\end{thebibliography}\n'
  // Split the first character of the last citation across the 2 MiB boundary.
  const row = '\\bibcite{first}{1}'.padEnd(63) + '\n'
  const aux = row.repeat(32767) + ' '.repeat(63) + '中文{last}\n'
  let output: string | undefined = bbl
  const compiler = { ...host.compiler }
  t.after(() => { Object.assign(host.compiler, compiler) })
  host.compiler.wait = async job => {
    await compiler.wait(job)
    const out = path.join(host.outputsDir, job.projectId, job.buildId)
    await fs.writeFile(path.join(out, 'output.aux'), aux)
    if (output) await fs.writeFile(path.join(out, 'output.bbl'), output)
  }
  host.compiler.result = job => ({
    ...compiler.result(job), outputFiles: ['output.pdf', 'output.aux', ...(output ? ['output.bbl'] : [])],
  })
  await page.goto(url)
  await button(page, 'Build files').waitFor()
  await button(page, 'References').click()
  await page.getByRole('button', { name: /Duplicate DOIs/ }).click()
  await button(page, 'library.bib:3').waitFor()
  assert.equal(await button(page, 'library.bib:2').count(), 0)
  await page.getByRole('button', { name: /Duplicate keys/ }).click()
  await button(page, 'library.bib:2').click()
  await page.locator('.cm-activeLine').filter({ hasText: 'Same key' }).waitFor()
  await button(page, 'output.bbl').click()
  const dialog = page.getByRole('dialog', { name: 'Build files' })
  await dialog.getByText(/copy of your manuscript/).waitFor()
  const download = page.waitForEvent('download')
  await dialog.getByRole('link', { name: 'Download' }).click()
  const file = await download
  assert.equal(file.suggestedFilename(), 'output.bbl')
  assert.equal(await fs.readFile(await file.path(), 'utf8'), bbl)
  output = '% $ biblatex auxiliary file $\n\\refsection{0}'
  await page.keyboard.press('Escape')
  const biber = page.waitForResponse(r => r.url().endsWith('/compile'))
  await button(page, 'Recompile').click()
  await biber
  await button(page, 'Build files').click()
  const region = page.getByRole('region', { name: 'Build files' })
  await region.getByText(/biblatex data/).waitFor()
  const first = page.waitForResponse(r => r.url().endsWith('/output.aux'))
  await region.getByRole('button', { name: 'output.aux' }).click()
  assert.equal((await first).headers()['content-range'], `bytes 0-2097151/${Buffer.byteLength(aux)}`)
  await region.getByText(/bibcite/).first().waitFor()
  await button(page, 'Load full file').click()
  await region.getByRole('button', { name: 'Find', exact: true }).click()
  const input = region.getByRole('searchbox')
  await input.fill('中文{last}')
  await input.press('Enter')
  await region.getByText('中文{last}').waitFor()
  await input.press('Escape')
  output = undefined
  const next = page.waitForResponse(r => r.url().endsWith('/compile'))
  await button(page, 'Recompile').click()
  await next
  await button(page, 'output.bbl').first().waitFor({ state: 'detached' })
  await page.close()
})

test('project search invalidates edits immediately and never replaces a truncated result', async () => {
  const page = await editor()
  let reads = 0
  const writes: unknown[] = []
  await page.route('**/sources?include=text', async route => {
    reads++
    await route.fulfill({ json: { files: [{ path: 'chapter.tex', content: 'old term\n' + 'match\n'.repeat(2001) }] } })
  })
  await page.route('**/replace', async route => {
    writes.push(route.request().postDataJSON())
    await route.fulfill({ json: { replaced: 1, skipped: [] } })
  })
  await button(page, 'Search').click()
  const query = page.getByPlaceholder('Search in project')
  const all = button(page, 'Replace all')
  await query.fill('old')
  await query.press('Enter')
  await page.locator('mark').first().waitFor()
  await page.waitForTimeout(350)
  assert.equal(reads, 1)
  await query.fill('match')
  assert.ok(await all.isDisabled())
  await page.getByText('Narrow your search to replace all matches.').waitFor()
  assert.ok(await all.isDisabled())
  assert.ok(await page.locator('mark').count() < 2000)
  await button(page, 'Load more').click()
  assert.equal(await page.locator('mark').count(), 160)
  await query.fill('term')
  await page.locator('mark').filter({ hasText: 'term' }).first().waitFor()
  await page.getByPlaceholder('Replace with').fill('new')
  await all.click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Replace all' }).click()
  await page.getByText('Replaced 1 match').first().waitFor()
  assert.deepEqual(writes, [{ files: [{ path: 'chapter.tex', edits: [{ from: 4, to: 8, expected: 'term', insert: 'new' }] }] }])
  await page.close()
})

test('the build status opens diagnostics and distinguishes success, warnings and failure', async t => {
  const page = await editor()
  const original = host.compiler.result
  t.after(async () => { host.compiler.result = original; await page.close() })
  const compiled = button(page, 'Compiled')
  assert.equal(await button(page, 'Logs').count(), 0)
  assert.equal(await compiled.getAttribute('aria-description'), 'Errors 0 · Warnings 2')
  assert.ok((await compiled.boundingBox())!.y > page.viewportSize()!.height - 50)
  await compiled.click()
  const summary = page.getByRole('region', { name: 'Logs' })
  await summary.getByText('Test warning').waitFor()
  await compiled.click()
  await summary.waitFor({ state: 'hidden' })
  host.compiler.result = job => {
    const result = original(job)
    return { ...result, status: 'failure', diagnostics: [
      ...result.diagnostics, { level: 'error', source: 'latex', message: 'Test error', raw: 'Test' },
    ] }
  }
  await button(page, 'Recompile').click()
  const failed = button(page, 'Build failed')
  await summary.getByText('Test error').waitFor()
  assert.equal(await failed.getAttribute('aria-description'), 'Errors 1 · Warnings 2')
  await failed.click()
  await summary.waitFor({ state: 'hidden' })
  await failed.click()
  await summary.waitFor()
})

test('left tools keep the PDF in place after resizing and all three history headers line up', async t => {
  const page = await editor()
  t.after(() => page.close())
  const rail = page.getByRole('navigation', { name: 'Panels' })
  const files = page.locator('[data-tool="files"]')
  const original = (await files.boundingBox())!
  const edge = original.x + original.width
  await page.mouse.move(edge, 300)
  await page.mouse.down()
  await page.mouse.move(edge + 60, 300, { steps: 5 })
  await page.mouse.up()
  const width = (await files.boundingBox())!.width
  assert.ok(width > original.width + 45)
  const preview = page.locator('#preview')
  const pdf = await preview.boundingBox()
  const toolbar = page.getByRole('toolbar', { name: 'Editor toolbar' })
  for (const name of ['Review', 'Chat', 'Files', 'Search', 'References']) {
    const entry = rail.getByRole('button', { name, exact: true })
    assert.ok((await entry.innerText()).startsWith(name))
    await entry.click()
    const panel = page.locator(`[data-tool="${name.toLowerCase()}"]`)
    const bounds = (await panel.boundingBox())!
    assert.equal(bounds.x, original.x)
    assert.equal(await page.locator('[data-tool]').count(), 1)
    if (name === 'Chat') assert.equal(await panel.locator('header').count(), 0)
    else assert.equal((await panel.locator('.h-panel-bar').first().boundingBox())!.height, (await toolbar.boundingBox())!.height)
    if (name === 'Review') {
      const track = (await button(page, 'Track changes').boundingBox())!
      assert.ok(Math.abs(track.x + track.width / 2 - bounds.x - width / 2) < 1)
    }
    if (name === 'Files') {
      const icons = await panel.locator('.h-panel-bar :is(button,a)').evaluateAll(els => els.map(el => el.getBoundingClientRect().x))
      assert.equal(icons.length, 5)
      assert.ok(icons.every((x, i) => Math.abs(x - icons[0]! - i * (icons[1]! - icons[0]!)) < 1))
    }
    if (['Review', 'Chat', 'Files'].includes(name)) {
      assert.equal(bounds.width, width)
      assert.deepEqual(await preview.boundingBox(), pdf)
    }
  }
  await button(page, 'History').click()
  await button(page, 'Back to editor').waitFor()
  await page.getByText('Current', { exact: true }).first().waitFor()
  for (const width of [1500, 1040]) {
    await page.setViewportSize({ width, height: 750 })
    const bottoms = await page.locator('aside > .min-h-panel-bar, section > .min-h-panel-bar').evaluateAll(
      els => els.map(el => el.getBoundingClientRect().bottom))
    assert.equal(bottoms.length, 3)
    assert.equal(new Set(bottoms).size, 1)
  }
})

test('a comment in the left panel reselects its source after switching tools', async t => {
  const page = await editor()
  t.after(() => page.close())
  const source = page.locator('.cm-content[contenteditable=true]').first()
  await source.getByText('ColTex!', { exact: false }).first().dblclick()
  await page.keyboard.press('ControlOrMeta+Alt+m')
  const review = page.locator('[data-tool="review"]')
  const field = review.getByPlaceholder('Add a comment…')
  await field.fill('Check wording')
  await button(page, 'Chat').click()
  const chat = page.getByPlaceholder('Message everyone in the project…')
  await chat.fill('Unsent text')
  await button(page, 'Review').click()
  assert.equal(await field.inputValue(), 'Check wording')
  await field.press('Enter')
  await review.getByText('Check wording').waitFor()
  await button(page, 'Chat').click()
  assert.equal(await chat.inputValue(), 'Unsent text')
  await source.click()
  await button(page, 'Review').click()
  await review.getByText('Check wording').click()
  assert.ok(await source.evaluate(el => el.ownerDocument.getSelection()?.toString().trim()))
})

test('settings separate sync services from account and retain activity links', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const base = new URL(url).origin
  await page.goto(base + '/#/settings')
  await page.locator('[data-setting="activity"]').waitFor()
  assert.equal(await page.getByRole('link', { name: 'Sign-in activity' }).count(), 0)
  await page.getByRole('link', { name: 'Sync services' }).click()
  const git = page.locator('[data-setting="git"]')
  const zotero = page.locator('[data-setting="zotero"]')
  await git.getByText('No tokens yet.').waitFor()
  await zotero.getByText('Not connected').waitFor()
  const centers = await git.evaluate(el => [el, el.parentElement!.parentElement!].map(node => {
    const rect = node.getBoundingClientRect()
    return rect.x + rect.width / 2
  }))
  assert.ok(Math.abs(centers[0]! - centers[1]!) < 1)
  assert.ok((await zotero.boundingBox())!.y > (await git.boundingBox())!.y)
  const key = page.getByLabel('API key')
  assert.equal(await key.count(), 0)
  await button(page, 'Connect').click()
  await key.waitFor()
  await button(page, 'Cancel').click()
  await key.waitFor({ state: 'hidden' })
  for (const path of ['/settings/activity', '/settings?setting=activity']) {
    await page.goto(base + '/#' + path)
    await page.locator('[data-setting="activity"][data-located]').waitFor()
    await page.locator('a[href="#/settings"][aria-current="page"]').waitFor()
  }
})

test('Agent puts the two prompts above the composer and keeps the header actions centered', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  await page.route('**/api/ai/status', route => route.fulfill({ json: {
    available: true, model: null, models: [], thinkingLevel: 'off', auto: { on: false }, web: false,
  } }))
  await page.route('**/ai/session/events', route => route.fulfill({
    contentType: 'text/event-stream',
    body: 'data: ' + JSON.stringify({ type: 'snapshot', state: { running: false, items: [], changes: { files: [] } } }) + '\n\n',
  }))
  await page.goto(url)
  await button(page, 'Agent').click()
  const labels = await page.locator('.editor-rail button').evaluateAll(els => els.slice(0, 6).map(el => el.getAttribute('aria-label')))
  assert.deepEqual(labels, ['Files', 'Search', 'References', 'Review', 'Chat', 'Agent'])
  const panel = page.locator('[data-tool="ai"]')
  const heading = panel.getByText('What are we working on?')
  await heading.waitFor()
  const explore = button(page, 'Explore this project')
  const check = button(page, 'Check cross-references')
  const composer = panel.getByRole('textbox', { name: 'Agent' })
  const bounds = (await panel.boundingBox())!
  const left = (await button(page, 'New chat').boundingBox())!
  const right = (await button(page, 'Chats').boundingBox())!
  assert.ok(Math.abs(left.x + right.x + right.width - (2 * bounds.x + bounds.width)) < 2)
  assert.equal(await panel.getByText('Agent', { exact: true }).count(), 0)
  const positions = await Promise.all([heading, explore, check, composer].map(async el => (await el.boundingBox())!.y))
  assert.deepEqual(positions, positions.toSorted((a, b) => a - b))
  await check.click()
  assert.match(await composer.inputValue(), /missing labels/)
})

test('Overview plots MB on one scale and identifies the separate live memory bases', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const MB = 1024 ** 2
  for (let i = 4; i >= 0; i--) {
    await host.monitor.record({
      projectCpu: 125, projectMem: 833 * MB, compilerCorePct: 4, compilerCpus: 2,
      serverCpu: 1, compilerCpu: 2, serverMem: (512 + i) * MB, serverMemLimit: 16384 * MB,
      compilerMem: 256 * MB, compilerMemLimit: 1024 * MB,
    }, Date.now() - i * 60_000)
  }
  await page.route('**/api/admin/stats', async route => {
    const response = await route.fetch()
    const stats = await response.json()
    stats.host = { ...stats.host, docker: true, memTotal: 16384 * MB, memAvailable: 8192 * MB }
    stats.containers = [
      { id: 'server', name: 'app', used: 512 * MB, limit: null },
      { id: 'compiler', name: 'worker', used: 256 * MB, limit: 1024 * MB },
    ]
    await route.fulfill({ response, json: stats })
  })
  await page.goto(new URL(url).origin + '/#/admin')
  const memory = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Memory', exact: true }) })
  await page.getByText(/of 16 GB host memory · no separate limit/).waitFor()
  await memory.getByText('833 MB').waitFor()
  await page.getByText('125.0%').waitFor()
  await page.getByText('256 MB / 1.0 GB').waitFor()
  assert.equal(await page.getByText('Memory (all containers)').count(), 0)
  await memory.locator('svg text').filter({ hasText: / MB$/ }).first().waitFor()
  assert.equal(await memory.locator('svg text').filter({ hasText: /%$/ }).count(), 0)
  assert.equal(await page.getByRole('progressbar').count(), 3)
})

test('service status excludes expired and MCP-only tokens and shows a connected Zotero account', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const token = { name: 'Laptop', id: '1', uses: ['git'], projects: null, expiresAt: null, lastUsedAt: null }
  await page.route('**/api/me/git-tokens', route => route.fulfill({ json: [
    token, { ...token, name: 'Old token', id: '2', expiresAt: '2021-01-01T00:00:00Z' },
    { ...token, name: 'MCP only', id: '3', uses: ['mcp'] },
  ] }))
  await page.route('**/api/me/zotero', route => route.fulfill({ json: { connected: true, username: 'Author' } }))
  await page.goto(new URL(url).origin + '/#/settings/sync')
  await page.getByText('Active tokens · 1').waitFor()
  assert.equal(await page.getByText('Laptop').count(), 0)
  await button(page, 'Manage tokens').click()
  await page.getByText('Laptop').waitFor()
  await page.getByText('Expired', { exact: true }).waitFor()
  assert.equal(await page.getByText('MCP only').count(), 0)
  await page.getByText('Connected as Author.').waitFor()
  await button(page, 'Disconnect').waitFor()
})

test('linked file tooltip uses read-only checks and never assumes the status', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const link = { path: 'chapter.tex', kind: 'project_file', sourceProjectName: 'Paper', sourcePath: 'part.tex', updatedAt: new Date().toISOString() }
  await page.route('**/linked-files', route => route.fulfill({ json: [link] }))
  await page.route('**/linked-files/sync', route => route.fulfill({ json: [{ ...link, sync: 'current' }] }))
  let status = 'current'
  await page.route('**/linked-files/status?*', route => route.fulfill({ json: { status } }))
  await page.goto(url)
  const icon = page.getByRole('img', { name: /Linked from Paper/ })
  for (const [next, label] of [['current', 'Saved copy is up to date'], ['refresh', 'Refresh needed'], ['unknown', 'Sync status unknown']] as const) {
    status = next
    await icon.hover()
    await page.getByRole('tooltip').filter({ hasText: label }).waitFor()
    await page.mouse.move(175, 300, { steps: 8 })
    await page.getByRole('tooltip').waitFor({ state: 'hidden' })
  }
})

test('message actions sit to the left, with a gap and independent click targets', async t => {
  const page = await editor()
  t.after(() => page.close())
  await button(page, 'Chat').click()
  const field = page.getByPlaceholder('Message everyone in the project…')
  await field.fill('Check actions')
  await field.press('Enter')
  const message = page.locator('[data-tool=chat] .group').getByText('Check actions', { exact: true })
  await message.waitFor()
  await message.hover()
  const edit = button(page, 'Edit message')
  const del = button(page, 'Delete message')
  await page.waitForFunction((el) => el.ownerDocument.defaultView!.getComputedStyle(el.parentElement!).opacity === '1',
    await edit.elementHandle())
  const a = (await edit.boundingBox())!
  const b = (await del.boundingBox())!
  assert.ok(a.width >= 28 && a.height >= 28 && b.width >= 28 && b.height >= 28)
  assert.ok(b.x - a.x - a.width >= 4 && b.x + b.width < (await message.boundingBox())!.x)
  await edit.click()
  await button(page, 'Cancel').click()
  await message.hover()
  await del.click()
  await page.getByText('Delete this message?').waitFor()
  await button(page, 'Cancel').click()
  await message.waitFor()
})

test('fold markers align with the first line and keep their distance from the line numbers', async t => {
  const page = await editor()
  t.after(() => page.close())
  const marker = page.locator('.cm-foldGutter [data-open]').first()
  await marker.waitFor()
  const box = (await marker.boundingBox())!
  const rows = await page.locator('.cm-lineNumbers .cm-gutterElement').evaluateAll(els => els.map(row => {
    const style = row.ownerDocument.defaultView!.getComputedStyle(row)
    const rect = row.getBoundingClientRect()
    return { top: rect.top, right: rect.right, height: parseFloat(style.lineHeight), visible: style.visibility !== 'hidden' }
  }))
  const number = rows.find(row => row.visible && Math.abs(row.top - box.y) < 1)!
  assert.ok(box.x - number.right >= 4 && Math.abs(box.y + box.height / 2 - number.top - number.height / 2) < 1)
  await marker.click()
  await page.locator('.cm-foldGutter span[title="Unfold line"]:visible').first().click()
})

test('Main document filters fragments, resolves shared chapters and persists a fixed selection', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const base = new URL(url).origin
  const created = await context.request.post(base + '/api/projects', { data: { name: 'Root selection' } })
  const id = (await created.json()).id
  const api = base + '/api/projects/' + id
  const source = '\\documentclass{article}\n\\begin{document}\n\\input{section}\n\\end{document}'
  for (const [name, text] of Object.entries({ 'main.tex': source, 'submission.tex': source, 'section.tex': 'Shared text', 'note.tex': '% \\documentclass{ignored}' })) {
    const response = await context.request.put(api + '/files/' + name, { data: text, headers: { 'content-type': 'text/plain' } })
    assert.equal(response.status(), 204)
  }
  await page.goto(base + '/#/project/' + id)
  await button(page, 'Find in PDF').waitFor()
  assert.equal(await button(page, 'Compile target').count(), 0)
  const open = async (name: string) => {
    await page.getByRole('treeitem').filter({ hasText: name }).click()
    await active(page, name).waitFor()
  }
  const build = async (file: string) => {
    const response = page.waitForResponse(r => r.url() === api + '/compile')
    await button(page, 'Recompile').click()
    assert.equal((await (await response).json()).rootFile, file)
  }
  await open('submission.tex')
  await build('submission.tex')
  await open('section.tex')
  await build('main.tex')
  const dialog = page.getByRole('dialog', { name: 'Project settings' })
  const main = dialog.getByRole('combobox', { name: 'Main document' })
  const below = async (label: string) => {
    const trigger = page.locator(`[data-slot="dialog-content"] button[aria-label="${label}"]`)
    await trigger.click()
    const list = page.locator('[data-slot="select-content"][data-state=open], [data-slot="popover-content"][data-state=open]').last()
    await list.waitFor()
    await list.evaluate(el => Promise.all(el.getAnimations().map((a: { finished: Promise<unknown> }) => a.finished)))
    const a = (await trigger.boundingBox())!
    const b = (await list.boundingBox())!
    assert.ok(b.y >= a.y + a.height - 1 && b.y + b.height <= page.viewportSize()!.height + 1, JSON.stringify({ label, a, b }))
    assert.equal(await trigger.locator('.lucide-chevron-down').count(), 1)
  }
  await button(page, 'Settings').click()
  await dialog.waitFor()
  assert.equal(await dialog.getByText('Root selection').count(), 0)
  assert.equal(await dialog.locator('[data-slot=dialog-header]').evaluate(el => el.offsetHeight), 44)
  assert.equal(await main.innerText(), 'Automatic')
  assert.equal(await dialog.locator('output').innerText(), 'main.tex')
  await below('Main document')
  assert.deepEqual(await page.getByRole('option').allTextContents(), ['Automatic', 'main.tex', 'submission.tex'])
  const changed = page.waitForResponse(r => r.url() === api + '/compile')
  await page.getByRole('option', { name: 'submission.tex' }).click()
  assert.equal((await (await changed).json()).rootFile, 'submission.tex')
  await page.reload()
  await button(page, 'Find in PDF').waitFor()
  await open('main.tex')
  await build('submission.tex')
  await button(page, 'Settings').click()
  await main.waitFor()
  assert.equal(await main.innerText(), 'submission.tex')
  await below('Main document')
  const reset = page.waitForResponse(r => r.url() === api + '/compile')
  await page.getByRole('option', { name: 'Automatic' }).click()
  assert.equal((await (await reset).json()).rootFile, 'main.tex')
  await below('Spell check')
  await page.keyboard.press('Escape')
  await below('TeX engine')
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 390, height: 670 })
  await below('Spell check')
  await page.keyboard.press('Escape')
  await below('Main document')
})
