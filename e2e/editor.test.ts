// Run with local PostgreSQL and Chromium (pnpm exec playwright install chromium).
// The production web build uses the server test harness and its own database.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { brotliDecompressSync, gunzipSync } from 'node:zlib'
import { after, before, test } from 'node:test'
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright'
import { TEXT_KEY, changesMap, relPos } from '../packages/review/src/index.ts'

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

test('remote entry assets negotiate compressed content without caching the HTML or touching API responses', async () => {
  const request = (url: string, encoding: string) => host.app.inject({
    method: 'GET', url, headers: { host: 'coltex.example.ts.net', 'x-forwarded-proto': 'https', 'accept-encoding': encoding },
  })
  const page = await request('/', 'br, gzip')
  assert.equal(page.statusCode, 200)
  assert.doesNotMatch(String(page.headers['cache-control']), /immutable/)
  const assets = [...page.body.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)].map(m => m[1]!)
  assert.ok(assets.length > 1)
  const assetDir = path.join('apps/web/dist/assets')
  const compiled = (await fs.readdir(assetDir)).filter(name => /\.(mjs|wasm)$/.test(name))
  assert.ok(compiled.some(name => name.startsWith('pdf.worker.min-') && name.endsWith('.mjs')))
  assert.ok(compiled.some(name => name.startsWith('hunspell-') && name.endsWith('.wasm')))
  assets.push(...compiled.map(name => `/assets/${name}`))
  let uncompressed = 0
  let transferred = 0
  for (const asset of assets) {
    const raw = await request(asset, 'identity')
    assert.equal(raw.statusCode, 200)
    assert.match(String(raw.headers['content-type']), asset.endsWith('.css') ? /text\/css/ : asset.endsWith('.wasm') ? /application\/wasm/ : /javascript/)
    assert.match(String(raw.headers['cache-control']), /immutable/)
    uncompressed += raw.rawPayload.length
    const br = await request(asset, 'br, gzip')
    transferred += br.rawPayload.length
    assert.match(String(br.headers.vary), /accept-encoding/i)
    if (raw.rawPayload.length < 1024) continue
    assert.equal(br.headers['content-encoding'], 'br')
    assert.deepEqual(brotliDecompressSync(br.rawPayload), raw.rawPayload)
    const gz = await request(asset, 'gzip')
    assert.equal(gz.headers['content-encoding'], 'gzip')
    assert.deepEqual(gunzipSync(gz.rawPayload), raw.rawPayload)
  }
  assert.ok(transferred < uncompressed / 2)
  const health = await request('/api/health', 'br, gzip')
  assert.equal(health.headers['content-encoding'], undefined)
  assert.deepEqual(health.json(), { ok: true })
})

test('the editor starts without probing for eval under the page CSP', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  await page.addInitScript(`
    window.blockedEval = []
    document.addEventListener('securitypolicyviolation', event => {
      if (event.blockedURI === 'eval') window.blockedEval.push(event.sourceFile)
    })
  `)
  const response = await page.goto(url)
  const policy = response?.headers()['content-security-policy'] ?? ''
  assert.match(policy, /script-src 'self'/)
  assert.doesNotMatch(policy, /'unsafe-eval'/)
  await page.locator('.cm-content').first().waitFor()
  assert.deepEqual(await page.evaluate('window.blockedEval'), [])
})

test('a phone can retry only after a module or startup request fails', async t => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'zh-CN', isMobile: true, colorScheme: 'dark' })
  t.after(() => page.close())
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(() => localStorage.setItem('coltex:locale', 'en'))
  await page.clock.install()
  let dropModule!: () => void
  const download = new Promise<void>(resolve => { dropModule = resolve })
  await page.route('**/assets/index-*.js', async route => {
    await download
    await route.abort('connectionreset')
  }, { times: 1 })
  await page.goto(url, { waitUntil: 'commit' })
  const retry = button(page, '重试')
  const brand = page.locator('#startup strong')
  await page.getByText('加载中…', { exact: true }).waitFor()
  assert.ok(await page.locator('html.dark #startup.auth-surface').isVisible())
  await page.clock.fastForward(30_000)
  assert.equal(await page.locator('#startup-retry').isVisible(), false)
  dropModule()
  await page.getByText('页面加载失败', { exact: true }).waitFor()
  assert.equal(await brand.innerText(), 'ColTex')
  assert.equal(await page.locator('#startup-track').isVisible(), false)
  assert.ok((await retry.boundingBox())!.height >= 44)
  await retry.focus()
  await page.keyboard.press('Enter')
  await page.locator('input[type=password]').waitFor()
  assert.equal(await page.locator('#startup').count(), 0)
  assert.equal(page.url(), url)
  let release!: () => void
  const stalled = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/setup', async route => {
    await stalled
    await route.abort()
  }, { times: 1 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByText('正在连接…').waitFor()
  const position = await brand.boundingBox()
  assert.equal(await retry.isVisible(), false)
  const track = page.locator('#startup-track')
  assert.ok(await track.isVisible())
  assert.equal(await track.evaluate(el => el.ownerDocument.defaultView!.getComputedStyle(el, '::after').animationName), 'none')
  await page.clock.fastForward(30_000)
  assert.equal(await retry.isVisible(), false)
  assert.ok(await track.isVisible())
  release()
  await page.getByText('连接失败', { exact: true }).waitFor()
  await retry.waitFor()
  assert.deepEqual(await brand.boundingBox(), position)
  assert.equal(await track.isVisible(), false)
  await retry.click()
  await page.locator('input[type=password]').waitFor()
  assert.equal(page.url(), url)
})

test('startup session failure offers retry while a signed-out response opens sign-in', async t => {
  const page = await browser.newPage({ locale: 'en-US' })
  t.after(() => page.close())
  page.on('pageerror', e => errors.push(e.message))
  let status = 503
  await page.route('**/api/auth/get-session*', route => route.fulfill({ status, json: { message: 'Session unavailable' } }))
  await page.goto(url)
  await page.getByText('Connection failed', { exact: true }).waitFor()
  status = 401
  await page.clock.install()
  let resume!: () => void
  const slow = new Promise<void>(resolve => { resume = resolve })
  await page.route('**/api/setup', async route => {
    await slow
    await route.continue()
  }, { times: 1 })
  await button(page, 'Try again').click()
  await page.getByText('Connecting…', { exact: true }).waitFor()
  await page.clock.fastForward(30_000)
  assert.equal(await page.locator('#startup-retry').isVisible(), false)
  resume()
  await page.locator('input[type=password]').waitFor()
  assert.equal(await page.locator('#startup').count(), 0)
})

test('public appearance follows the browser without resetting sign-in, setup or invitation forms', async t => {
  const page = await browser.newPage({ colorScheme: 'dark', locale: 'en-US' })
  t.after(() => page.close())
  const base = new URL(url).origin
  const email = 'member@example.test'
  await page.goto(base)
  await page.locator('html.dark .auth-card #email').fill(email)
  await page.emulateMedia({ colorScheme: 'light' })
  await page.locator('html:not(.dark) .auth-card #email').waitFor()
  assert.equal(await page.locator('#email').inputValue(), email)

  await page.route('**/api/invites/example', route => route.fulfill({
    json: { email, role: 'user', expiresAt: new Date(Date.now() + 86400000).toISOString() },
  }))
  await page.goto(base + '/#/invite/example')
  await page.locator('.auth-card #confirm').waitFor()
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.locator('html.dark .auth-card #email[readonly]').waitFor()
  assert.equal(await page.locator('#email').inputValue(), email)

  await page.route('**/api/setup', route => route.fulfill({ json: { needsSetup: true, language: null } }))
  await page.reload()
  await page.locator('html.dark .auth-card #confirm').waitFor()
  await button(page, 'Create administrator').waitFor()
  assert.equal(await page.evaluate(() => localStorage.getItem('coltex:theme')), null)
})

test('account language follows sign-in across browsers and stays out of the public page', async t => {
  const base = new URL(url).origin
  const preferences = base + '/api/me/preferences'
  const email = 'language@example.test'
  const password = 'Testing-only-003'
  const invite = await (await context.request.post(base + '/api/admin/invites', { data: { email } })).json()
  const first = await browser.newPage({ locale: 'en-US' })
  const other = await browser.newPage({ locale: 'ja-JP', colorScheme: 'dark' })
  for (const page of [first, other]) {
    t.after(() => page.close())
    page.setDefaultTimeout(6000)
    page.on('pageerror', e => errors.push(e.message))
    await page.addInitScript(() => localStorage.setItem('coltex:locale', 'de'))
  }
  const language = (page: Page) => page.locator('html').getAttribute('lang')
  const signIn = async (page: Page, address: string, secret: string) => {
    await page.locator('#email').fill(address)
    await page.locator('#password').fill(secret)
    await page.locator('form button[type=submit]').click()
    await page.getByText(address, { exact: true }).waitFor()
  }
  const appearance = base + '/#/settings/appearance'
  assert.ok((await first.request.post(base + '/api/invites/' + invite.token + '/accept', {
    data: { name: 'Languages', email, password },
  })).ok())
  let reads = 0
  first.on('request', req => { if (req.url() === preferences && req.method() === 'GET') reads++ })
  await first.goto(appearance)
  const selected = first.locator('[data-setting=language] button[aria-pressed=true]')
  await selected.waitFor()
  assert.equal(await language(first), 'en')
  assert.equal((await (await first.request.get(preferences)).json()).locale, null)
  // Clicking the already displayed browser language must still pin it to this account.
  const saved = first.waitForResponse(r => r.url() === preferences && r.request().method() === 'PUT')
  await button(first, 'English').click()
  assert.equal((await (await saved).json()).locale, 'en')
  await button(first, '简体中文').click()
  await first.locator('html[lang=zh-CN] [data-setting=language] button[lang=zh-CN][aria-pressed=true]').waitFor()
  assert.equal(reads, 1)

  let publicReads = 0
  other.on('request', req => { if (req.url() === preferences) publicReads++ })
  await other.goto(base)
  await other.locator('#email').waitFor()
  assert.equal(await language(other), 'ja')
  assert.equal(publicReads, 0)
  assert.ok(await other.locator('html.dark #email').isVisible())
  await signIn(other, email, password)
  assert.equal(await other.locator('html.dark').count(), 0)
  assert.equal(await language(other), 'zh-CN')
  await other.reload()
  await other.getByText(email, { exact: true }).waitFor()
  assert.equal(await language(other), 'zh-CN')

  await other.getByText(email, { exact: true }).click()
  await other.getByRole('menuitem', { name: '退出登录' }).click()
  await other.locator('html.dark #email').waitFor()
  assert.equal(await language(other), 'ja')
  await button(other, '言語').click()
  await other.getByRole('menuitem', { name: 'English' }).click()
  await other.locator('html[lang=en] #email').waitFor()
  await signIn(other, 'author@example.test', 'Correct-horse-1')
  assert.equal(await language(other), 'ja')
  assert.equal((await (await other.request.get(preferences)).json()).locale, null)
  assert.equal((await (await first.request.get(preferences)).json()).locale, 'zh-CN')

  // A temporary preference failure uses the browser without overwriting the account.
  await first.route('**/api/me/preferences', route => route.fulfill({ status: 503, json: {} }), { times: 1 })
  await first.reload()
  await selected.waitFor()
  assert.equal(await language(first), 'en')
  await first.reload()
  await selected.waitFor()
  assert.equal(await language(first), 'zh-CN')
  // Simulate an expired session without navigating away.
  await first.context().clearCookies()
  await first.locator('html').evaluate(el => el.ownerDocument.defaultView!.dispatchEvent(new Event('coltex:unauthorized')))
  await first.locator('#email').waitFor()
  assert.equal(await language(first), 'en')
})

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

test('workspace branding scales together and the shortcuts list scrolls below its centered title', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  await page.goto(new URL(url).origin)
  const brand = page.locator('[data-sidebar=header]').getByRole('link', { name: 'ColTex' })
  await brand.waitFor()
  const mark = (await brand.locator('svg').locator('..').boundingBox())!
  const size = await brand.getByText('ColTex', { exact: true }).evaluate(el => parseFloat(el.ownerDocument.defaultView!.getComputedStyle(el).fontSize))
  assert.ok(size > 15 && Math.abs(mark.width / size - 28 / 15) < 0.02)
  assert.equal(mark.width, mark.height)
  await page.goto(url)
  await button(page, 'Shortcuts').click()
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  const header = dialog.locator('[data-slot=dialog-header]')
  const close = dialog.getByRole('button', { name: 'Close', exact: true })
  await header.waitFor()
  await dialog.evaluate(el => Promise.all(el.getAnimations().map((a: { finished: Promise<unknown> }) => a.finished)))
  for (const width of [1500, 390]) {
    await page.setViewportSize({ width, height: 750 })
    // Chromium can update dvh a frame after the viewport resize.
    await page.waitForFunction(el => {
      const rect = el.getBoundingClientRect()
      const view = el.ownerDocument.defaultView!
      return rect.height <= view.innerHeight * 0.85 + 1 && rect.width <= view.innerWidth - 30
    }, await dialog.elementHandle())
    const bar = (await header.boundingBox())!
    const x = (await close.boundingBox())!
    const center = await header.getByRole('heading').evaluate(el => {
      const range = el.ownerDocument.createRange()
      range.selectNodeContents(el)
      const rect = range.getBoundingClientRect()
      return rect.left + rect.width / 2
    })
    assert.ok(Math.abs(center - bar.x - bar.width / 2) < 1)
    assert.ok(x.x > bar.x + bar.width - 50 && Math.abs(x.y + x.height / 2 - bar.y - bar.height / 2) < 1, JSON.stringify({ bar, x }))
    assert.equal(await header.evaluate(el => el.ownerDocument.defaultView!.getComputedStyle(el).borderBottomWidth), '1px')
    const first = (await dialog.getByRole('heading', { name: 'Common' }).boundingBox())!
    assert.ok(first.y - bar.y - bar.height >= 16)
  }
  const before = await header.boundingBox()
  await dialog.getByText('Cancel editing, or leave the table').scrollIntoViewIfNeeded()
  assert.deepEqual(await header.boundingBox(), before)
  await close.click()
  await dialog.waitFor({ state: 'hidden' })
})

test('compact quick open finds translated commands and keeps focus inside dialogs', async () => {
  const page = await context.newPage()
  await page.route('**/api/me/preferences', route => route.fulfill({ json: { theme: null, locale: 'zh-CN', avatarHue: null } }))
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
  await page.keyboard.press('Escape')
  await page.close()
})

test('compiled PDF zoom changes page size in both embedded and detached previews', async t => {
  const page = await editor()
  t.after(() => page.close())
  const check = async (view: Page) => {
    const sheet = view.locator('.pdfViewer .page').first()
    await sheet.locator('canvas').first().waitFor()
    const width = () => sheet.evaluate(el => el.clientWidth)
    const percent = view.getByRole('button', { name: /^\d+%$/ })
    assert.equal(await view.getByRole('textbox', { name: 'Zoom percentage' }).count(), 0)
    const choose = async (name: string) => {
      await percent.click()
      await view.getByRole('menuitem', { name, exact: true }).click()
    }
    await choose('100%')
    assert.equal(await percent.innerText(), '100%')
    const normal = await width()
    await button(view, 'Zoom in').click()
    const larger = await width()
    assert.ok(larger > normal && parseFloat(await percent.innerText()) > 100)
    await button(view, 'Zoom out').click()
    const smaller = await width()
    assert.ok(smaller < larger)
    await choose('50%')
    assert.equal(await percent.innerText(), '50%')
    assert.ok(Math.abs((await width()) * 2 - normal) < 4)
    await choose('200%')
    assert.equal(await percent.innerText(), '200%')
    assert.ok(Math.abs(await width() - normal * 2) < 4)

    // Both thumbs must be draggable before selecting any text, even with overlay scrollbars.
    const viewport = view.locator('[data-radix-scroll-area-viewport]:has(.pdfViewer)')
    const area = viewport.locator('..')
    const horizontal = area.locator('[data-orientation=horizontal] > div')
    const vertical = area.locator('[data-orientation=vertical] > div')
    const offset = () => viewport.evaluate(el => [el.scrollLeft, el.scrollTop])
    await viewport.evaluate(el => el.scrollTo(0, 0))
    await horizontal.waitFor()
    await vertical.waitFor()
    const frame = (await viewport.boundingBox())!
    const bottom = (await horizontal.boundingBox())!
    const right = (await vertical.boundingBox())!
    assert.ok(Math.abs(frame.y + frame.height - bottom.y) < 15)
    assert.ok(Math.abs(frame.x + frame.width - right.x) < 15)
    const drag = async (thumb: typeof bottom, dx: number, dy: number) => {
      const x = thumb.x + thumb.width / 2
      const y = thumb.y + thumb.height / 2
      await view.mouse.move(x, y)
      await view.mouse.down()
      await view.mouse.move(x + dx, y + dy, { steps: 6 })
      await view.mouse.up()
    }
    await drag(bottom, 65, 0)
    const [left, top] = await offset()
    assert.ok(left > 0 && top === 0)
    await drag(right, 0, 70)
    const [nextLeft, nextTop] = await offset()
    assert.ok(nextTop > 0 && nextLeft === left)
    await choose('Fit page')
    await view.getByTitle('Fit page', { exact: true }).waitFor()
    await horizontal.waitFor({ state: 'hidden' })
    await vertical.waitFor()
    await choose('Fit width')
    await view.getByTitle('Fit width', { exact: true }).waitFor()
  }
  await check(page)
  const popup = await detach(page)
  await check(popup)
  await popup.close()
  await page.locator('.pdfViewer .page canvas').first().waitFor()
  await button(page, 'Zoom in').waitFor()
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
  const offset = () => page.locator('[data-radix-scroll-area-viewport]:has(.pdfViewer)').evaluate(el => el.scrollTop)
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

test('references locate duplicates and only Build files exposes the generated bibliography', async t => {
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
  assert.equal(await page.locator('[data-tool="references"]').getByRole('button', { name: 'output.bbl' }).count(), 0)
  await button(page, 'Build files').click()
  const region = page.getByRole('region', { name: 'Build files' })
  await region.getByRole('button', { name: 'output.bbl' }).click()
  await region.getByText(/copy of your manuscript/).waitFor()
  const body = page.locator('body')
  await body.evaluate(el => Object.defineProperty(el.ownerDocument.defaultView!.navigator, 'clipboard', {
    value: { writeText: async (s: string) => { el.dataset.clip = s } },
  }))
  await region.getByRole('button', { name: 'Copy', exact: true }).click()
  await region.getByRole('button', { name: 'Copied' }).waitFor()
  assert.equal(await body.getAttribute('data-clip'), bbl)
  const download = page.waitForEvent('download')
  await region.getByRole('link', { name: 'Download', exact: true }).click()
  const file = await download
  assert.equal(file.suggestedFilename(), 'output.bbl')
  assert.equal(await fs.readFile(await file.path(), 'utf8'), bbl)
  output = '% $ biblatex auxiliary file $\n\\refsection{0}'
  await button(page, 'Build files').click()
  const biber = page.waitForResponse(r => r.url().endsWith('/compile'))
  await button(page, 'Recompile').click()
  await biber
  await button(page, 'Build files').click()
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

test('a failed save warns on switch and leaves the tab open until a fresh request', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const base = new URL(url).origin
  const { id } = await (await page.request.post(base + '/api/projects', { data: { name: 'Blocked switch' } })).json()
  const root = base + '/api/projects/' + id + '/files/'
  for (const name of ['main.tex', 'other.tex']) {
    assert.equal((await page.request.put(root + name, { data: 'Original\n', headers: { 'content-type': 'text/plain' } })).status(), 204)
  }
  await page.goto(base + '/#/project/' + id)
  await active(page, 'main.tex').waitFor()
  const source = page.locator('.cm-content').first()
  await source.click()
  let full = true
  const write = host.store.writeFile.bind(host.store)
  t.mock.method(host.store, 'writeFile', async (...args: Parameters<typeof write>) => {
    if (full && args[0] === id && args[1] === 'main.tex') throw Object.assign(new Error('full'), { code: 'ENOSPC' })
    return write(args[0], args[1], args[2], args[3])
  })
  const other = page.locator('[data-tool=files]').getByRole('treeitem').filter({ hasText: 'other.tex' })
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type('KEPT')
  await page.getByText('Server storage is full.', { exact: true }).waitFor()
  await other.click()
  await page.locator('[data-sonner-toast]').filter({ hasText: 'The current tab is still open.' }).waitFor()
  assert.equal(await active(page, 'main.tex').count(), 1)
  full = false
  await page.getByText('Saved', { exact: true }).waitFor()
  assert.match((await host.store.readFile(id, 'main.tex')).toString(), /KEPT/)
  assert.equal(await active(page, 'main.tex').count(), 1)
  await other.click()
  await active(page, 'other.tex').waitFor()
})

test('typing cancels a file switch while a save is blocked', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const base = new URL(url).origin
  const { id } = await (await page.request.post(base + '/api/projects', { data: { name: 'Blocked switch' } })).json()
  const root = base + '/api/projects/' + id + '/files/'
  for (const name of ['main.tex', 'other.tex']) {
    assert.equal((await page.request.put(root + name, { data: 'Original\n', headers: { 'content-type': 'text/plain' } })).status(), 204)
  }
  await page.goto(base + '/#/project/' + id)
  await active(page, 'main.tex').waitFor()
  const source = page.locator('.cm-content').first()
  await source.click()
  const blocked = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const write = host.store.writeFile.bind(host.store)
  t.mock.method(host.store, 'writeFile', async (...args: Parameters<typeof write>) => {
    if (args[0] === id && args[1] === 'main.tex') {
      blocked.resolve()
      await release.promise
    }
    return write(args[0], args[1], args[2], args[3])
  })
  const other = page.locator('[data-tool=files]').getByRole('treeitem').filter({ hasText: 'other.tex' })
  try {
    await page.keyboard.press('ControlOrMeta+End')
    await page.keyboard.type('FIRST')
    await other.click()
    await Promise.race([blocked.promise, page.waitForTimeout(5000).then(() => { throw new Error('No save attempt') })])
    await source.click()
    await page.keyboard.press('ControlOrMeta+End')
    await page.keyboard.type('SECOND')
  } finally { release.resolve() }
  for (let i = 0; i < 60; i++) {
    if ((await host.store.readFile(id, 'main.tex')).toString().includes('FIRSTSECOND')) break
    await page.waitForTimeout(100)
  }
  assert.match((await host.store.readFile(id, 'main.tex')).toString(), /FIRSTSECOND/)
  await page.waitForTimeout(300)
  assert.equal(await active(page, 'main.tex').count(), 1)
  await other.click()
  await active(page, 'other.tex').waitFor()
})

test('typing, root directives, file switches and remote edits keep latest content and target', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const base = new URL(url).origin
  const project = await (await page.request.post(base + '/api/projects', { data: { name: 'Editor hot path' } })).json()
  const put = (path: string, text: string) => page.request.put(base + `/api/projects/${project.id}/files/${path}`, {
    data: text, headers: { 'content-type': 'text/plain' },
  })
  const doc = (name: string) => `\\documentclass{article}\n\\begin{document}\n${name}\n\\end{document}\n`
  for (const [name, text] of [['main.tex', doc('main')], ['submission.tex', doc('submission')], ['sec.tex', doc('sec')]] as const) {
    assert.equal((await put(name, text)).status(), 204)
  }
  const openFile = async (p: Page, name: string) => {
    await p.locator('[data-tool=files]').getByRole('treeitem').filter({ hasText: name }).click()
    await active(p, name).waitFor()
  }
  await page.goto(`${base}/#/project/${project.id}`)
  const source = page.locator('.cm-content').first()
  await source.waitFor()
  await button(page, 'Compiled').waitFor()
  assert.equal(await button(page, 'Preview out of date').count(), 0, 'first open is not an edit')

  // A root directive typed just before Recompile must be used by the immediate build.
  await source.click()
  await page.keyboard.press('ControlOrMeta+Home')
  await page.keyboard.type('% !TeX root = submission.tex\n')
  const compiled = page.waitForResponse(r => r.url() === base + `/api/projects/${project.id}/compile`)
  await button(page, 'Recompile').click()
  assert.equal((await (await compiled).json()).rootFile, 'submission.tex')
  await page.locator('button[aria-label="Recompile"][title="Compile target · submission.tex"]').first().waitFor()
  await button(page, 'Compiled').waitFor()
  assert.equal(await button(page, 'Preview out of date').count(), 0)

  // Immediate switch after typing must not lose the last edit on the server.
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type('\nLIVE_MARK')
  await openFile(page, 'submission.tex')
  let persisted = false
  for (let i = 0; i < 40 && !persisted; i++) {
    const body = await (await page.request.get(base + `/api/projects/${project.id}/files/main.tex`)).text()
    persisted = body.includes('LIVE_MARK')
    if (!persisted) await page.waitForTimeout(100)
  }
  assert.equal(persisted, true, 'last keystrokes persisted after switching')

  // Return to main, close it, edit sec in another collaborator tab, then reopen it:
  // the remote change marks the preview stale even though main was never edited again.
  await openFile(page, 'main.tex')
  await openFile(page, 'sec.tex')
  await openFile(page, 'main.tex')
  const other = await context.newPage()
  t.after(() => other.close())
  await other.goto(`${base}/#/project/${project.id}`)
  await other.locator('.cm-content').first().waitFor()
  await openFile(other, 'sec.tex')
  const otherSource = other.locator('.cm-content').first()
  await otherSource.click()
  await other.keyboard.press('ControlOrMeta+End')
  await other.keyboard.type('\nREMOTE_MARK')
  let remotePersisted = false
  for (let i = 0; i < 40 && !remotePersisted; i++) {
    const body = await (await page.request.get(base + `/api/projects/${project.id}/files/sec.tex`)).text()
    remotePersisted = body.includes('REMOTE_MARK')
    if (!remotePersisted) await page.waitForTimeout(100)
  }
  assert.equal(remotePersisted, true)
  await openFile(page, 'sec.tex')
  await button(page, 'Preview out of date').waitFor()
  const current = await page.locator('.cm-content').first().innerText()
  assert.match(current, /REMOTE_MARK/)
})

test('identical paste keeps the preview current and real edits still auto compile', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const base = new URL(url).origin
  const project = await (await page.request.post(base + '/api/projects', { data: { name: 'Paste and compile' } })).json()
  const text = '\\documentclass{article}\n\\begin{document}\nExample\n\\end{document}\n'
  await host.store.writeFile(project.id, 'main.tex', text)
  await page.addInitScript(key => localStorage.setItem(key, JSON.stringify({ autoCompile: true })), 'coltex:compile:' + project.id)
  const endpoint = base + '/api/projects/' + project.id + '/compile'
  let builds = 0
  page.on('request', r => { if (r.url() === endpoint) builds++ })
  await page.goto(base + '/#/project/' + project.id)
  const source = page.locator('.cm-content').first()
  const paste = async (value: string) => {
    await source.click()
    await page.keyboard.press('ControlOrMeta+a')
    await source.evaluate((el, text) => {
      const view = el.ownerDocument.defaultView!
      const data = new view.DataTransfer()
      data.setData('text/plain', text)
      el.dispatchEvent(new view.ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    }, value)
  }
  await button(page, 'Compiled').waitFor()
  await paste(text)
  await page.waitForTimeout(250)
  assert.equal(await button(page, 'Preview out of date').count(), 0)
  await page.waitForTimeout(2000)
  assert.equal(builds, 1, 'no redundant automatic build')
  const compiled = page.waitForResponse(r => r.url() === endpoint)
  await paste(text.replace('Example', 'Changed'))
  await button(page, 'Preview out of date').waitFor()
  assert.equal((await compiled).status(), 200)
  await button(page, 'Compiled').waitFor()
  assert.equal(builds, 2)
})

test('main document candidates update after immediately switching away from a new fragment', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const base = new URL(url).origin
  const project = await (await page.request.post(base + '/api/projects', { data: { name: 'Switch targets' } })).json()
  await host.store.writeFile(project.id, 'other.tex', '\\documentclass{article}\n')
  await page.goto(base + '/#/project/' + project.id)
  await button(page, 'Compiled').waitFor()
  await page.locator('.cm-content').first().click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText('Just a fragment')
  await page.getByRole('treeitem').filter({ hasText: 'other.tex' }).click()
  await active(page, 'other.tex').waitFor()
  await button(page, 'Settings').click()
  await page.getByRole('combobox', { name: 'Main document' }).click()
  await page.getByRole('option', { name: 'other.tex' }).waitFor()
  await page.getByRole('option', { name: 'main.tex' }).waitFor({ state: 'detached', timeout: 3000 })
  assert.deepEqual(await page.getByRole('option').allTextContents(), ['Automatic', 'other.tex'])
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
  assert.equal(await page.locator('mark').count(), 80)
  // Scrolling the button into view also paginates. Exercise the button alone.
  await button(page, 'Load more').evaluate(el => el.click())
  assert.equal(await page.locator('mark').count(), 160)
  await button(page, 'Load more').scrollIntoViewIfNeeded()
  await page.locator('mark').nth(239).waitFor()
  assert.equal(await page.locator('mark').count(), 240)
  await query.fill('term')
  await page.locator('mark').filter({ hasText: 'term' }).first().waitFor()
  await page.getByPlaceholder('Replace with').fill('new')
  await all.click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Replace all' }).click()
  await page.getByText('Replaced 1 match').first().waitFor()
  assert.deepEqual(writes, [{ files: [{ path: 'chapter.tex', edits: [{ from: 4, to: 8, expected: 'term', insert: 'new' }] }] }])
  await page.close()
})

test('project search reports skipped encodings across cached searches', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const base = new URL(url).origin
  const { id } = await (await page.request.post(base + '/api/projects', { data: { name: 'Mixed sources' } })).json()
  await host.store.writeFile(id, 'main.tex', 'healthy')
  await host.store.writeFile(id, 'old.bib', Buffer.from([0x41, 0xe9]))
  await page.goto(`${base}/#/project/${id}`)
  await page.locator('.cm-content').first().waitFor()
  await button(page, 'Search').click()
  const query = page.getByPlaceholder('Search in project')
  for (const term of ['healthy', '�']) {
    await query.fill(term)
    await query.press('Enter')
    await page.getByText(term === 'healthy' ? /1 result · in 1 file/ : 'No results', { exact: true }).first().waitFor()
    await page.getByText('Skipped non-UTF-8 files: old.bib').waitFor()
  }
  assert.deepEqual(await host.store.readFile(id, 'old.bib'), Buffer.from([0x41, 0xe9]))
})

test('project search reuses cached sources and refreshes them after edits and tree changes', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  let workers = 0
  let searchWorkers = 0
  page.on('worker', worker => {
    workers++
    if (worker.url().includes('search.worker')) searchWorkers++
  })
  const base = new URL(url).origin
  const project = await (await page.request.post(base + '/api/projects', { data: { name: 'Search cache' } })).json()
  await host.store.writeFile(project.id, 'main.tex', 'Alpha beta\ncolour color\n')
  await host.store.writeFile(project.id, 'extra.tex', 'Alpha gamma\nalpha beta\n')
  let fullResponses = 0
  let notModified = 0
  page.on('response', async res => {
    if (!res.url().includes(`/api/projects/${project.id}/sources?include=text`)) return
    const body = await res.json().catch(() => null) as { notModified?: boolean } | null
    if (body?.notModified) notModified++
    else fullResponses++
  })
  await page.goto(`${base}/#/project/${project.id}`)
  const source = page.locator('.cm-content').first()
  await source.waitFor()
  await button(page, 'Search').click()
  const query = page.getByPlaceholder('Search in project')
  await query.fill('alpha')
  await query.press('Enter')
  await page.getByText('3 results · in 2 files').waitFor()
  assert.equal(fullResponses, 1)
  assert.equal(notModified, 0)
  assert.ok(workers > 0, 'matching runs in a Web Worker')

  // Changing options or the query reuses the cached corpus after a version check.
  await button(page, 'Match case').click()
  await page.getByText('1 result · in 1 file').waitFor()
  await page.waitForTimeout(50)
  assert.equal(fullResponses, 1)
  assert.ok(notModified >= 1)
  const unchangedBeforeRegex = notModified
  await query.fill('(?<word>gamma)')
  await button(page, 'Regular expression').click()
  await page.getByText('1 result · in 1 file').waitFor()
  await page.waitForTimeout(50)
  assert.equal(fullResponses, 1)
  assert.ok(notModified > unchangedBeforeRegex)
  let replaceBody: { files: { path: string; edits: { from: number; to: number; expected: string; insert: string }[] }[] } | undefined
  await page.route('**/replace', async route => {
    replaceBody = route.request().postDataJSON()
    await route.fulfill({ json: { replaced: 1, skipped: [] } })
  })
  await page.getByPlaceholder('Replace with').fill('$<word>!')
  await button(page, 'Replace all').click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Replace all' }).click()
  await page.getByText('Replaced 1 match').waitFor()
  assert.deepEqual(replaceBody?.files.map(f => [f.path, f.edits.map(e => [e.expected, e.insert])]), [['extra.tex', [['gamma', 'gamma!']]]])

  // Worker errors still reach the panel without falling back to stale results.
  await query.fill('(')
  await page.getByText(/Invalid regular expression/).waitFor()
  await query.fill('alpha')
  await page.getByText('1 result · in 1 file').waitFor()
  await button(page, 'Regular expression').click()
  await button(page, 'Match case').click()
  await page.getByText('3 results · in 2 files').waitFor()
  await page.waitForTimeout(50)
  assert.equal(fullResponses, 1)

  // A local edit is flushed by the server and invalidates the cached version.
  await source.click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(' alpha local')
  await page.waitForTimeout(400)
  await query.fill('alpha local')
  await query.press('Enter')
  await page.locator('mark').filter({ hasText: 'alpha local' }).waitFor()
  await page.waitForTimeout(50)
  assert.equal(fullResponses, 2)

  // A newly added file is discovered on the next search.
  const added = await page.request.put(base + `/api/projects/${project.id}/files/added.tex`, {
    data: 'alpha added\n', headers: { 'content-type': 'text/plain' },
  })
  assert.equal(added.status(), 204)
  await query.fill('alpha added')
  await query.press('Enter')
  await page.locator('mark').filter({ hasText: 'alpha added' }).waitFor()
  await page.waitForTimeout(50)
  assert.equal(fullResponses, 3)
  assert.equal(searchWorkers, 1, 'queries and corpus updates reuse the same worker')

  // Closing and reopening the panel releases the cached corpus (a fresh request).
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await query.waitFor()
  await query.fill('alpha added')
  await query.press('Enter')
  await page.locator('mark').filter({ hasText: 'alpha added' }).waitFor()
  await page.waitForTimeout(50)
  assert.equal(fullResponses, 4)
})

test('project search refreshes on demand and skips stale whole-word replacements', async t => {
  if (process.env.TEST_STORAGE === 's3') return t.skip('requires an in-place local edit')
  const page = await context.newPage()
  t.after(() => page.close())
  const base = new URL(url).origin
  const project = await (await page.request.post(base + '/api/projects', { data: { name: 'Search revision' } })).json()
  const file = path.join(host.projectsDir, project.id, 'external.tex')
  const write = async (text: string) => {
    await fs.writeFile(file, text)
    await fs.utimes(file, 1734000000, 1734000000)
  }
  await write('foo bar\n')
  await page.goto(`${base}/#/project/${project.id}`)
  await page.locator('.cm-content').first().waitFor()
  await button(page, 'Search').click()
  await button(page, 'Whole word').click()
  await page.getByPlaceholder('Search in project').fill('foo')
  const result = page.getByText('1 result · in 1 file')
  await result.waitFor()
  const refresh = page.waitForResponse(r => r.url().includes('/sources?include=text'))
  await button(page, 'Search again').click()
  assert.equal(new URL((await refresh).url()).searchParams.has('version'), false)
  await result.waitFor()
  await write('fooxbar\n')
  await page.getByPlaceholder('Replace with').fill('new')
  await button(page, 'Replace all').click()
  const replace = page.waitForResponse(r => r.url().endsWith('/replace'))
  await page.getByRole('alertdialog').getByRole('button', { name: 'Replace all' }).click()
  assert.deepEqual(await (await replace).json(), { replaced: 0, skipped: ['external.tex'] })
  await page.getByText('No results').waitFor()
  assert.equal(await fs.readFile(file, 'utf8'), 'fooxbar\n')

  // A new query reuses the updated corpus and its matching revision.
  await page.getByPlaceholder('Search in project').fill('fooxbar')
  await result.waitFor()
  await button(page, 'Replace all').click()
  const retry = page.waitForResponse(r => r.url().endsWith('/replace'))
  await page.getByRole('alertdialog').getByRole('button', { name: 'Replace all' }).click()
  assert.deepEqual(await (await retry).json(), { replaced: 1, skipped: [] })
  await page.getByText('No results').waitFor()
  assert.equal(await fs.readFile(file, 'utf8'), 'new\n')
})

test('project search cancels obsolete requests and ignores late results', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const base = new URL(url).origin
  const project = await (await page.request.post(base + '/api/projects', { data: { name: 'Search cancel' } })).json()
  let calls = 0
  await page.route('**/sources?include=text*', async route => {
    calls++
    if (calls === 1) {
      await new Promise(r => setTimeout(r, 700))
      await route.fulfill({ json: { files: [{ path: 'slow.tex', content: 'oldterm\n' }], version: 'v1' } }).catch(() => {})
    } else {
      await route.fulfill({ json: { files: [{ path: 'fast.tex', content: 'newterm\n' }], version: 'v2' } })
    }
  })
  await page.goto(`${base}/#/project/${project.id}`)
  await page.locator('.cm-content').first().waitFor()
  await button(page, 'Search').click()
  const query = page.getByPlaceholder('Search in project')
  await query.fill('oldterm')
  await query.press('Enter')
  await page.getByText('Searching…').waitFor()
  await query.fill('newterm')
  await query.press('Enter')
  await page.locator('mark').filter({ hasText: 'newterm' }).waitFor()
  // Let the first request's delayed response arrive; it must not replace the latest result.
  await page.waitForTimeout(900)
  assert.equal(await page.locator('mark').filter({ hasText: 'newterm' }).count(), 1)
  assert.equal(await page.locator('mark').filter({ hasText: 'oldterm' }).count(), 0)
  assert.equal(await page.getByText('slow.tex').count(), 0)
  assert.ok(calls >= 2)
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
  // A backend can fail before writing its own log, leaving only TeX warnings.
  const message = 'Biber: cannot open inc.lock: Read-only file system'
  host.compiler.result = job => ({ ...original(job), status: 'failure', message })
  await button(page, 'Recompile').click()
  await summary.getByText(message, { exact: true }).waitFor()
  host.compiler.result = original
  await button(page, 'Recompile').click()
  await compiled.waitFor()
  await summary.getByText(message, { exact: true }).waitFor({ state: 'detached' })
})

test('the project name and save status are centered together without hiding header actions', async t => {
  const page = await editor()
  t.after(() => page.close())
  const header = page.getByRole('banner')
  const rename = header.getByRole('button', { name: 'Rename project' })
  await header.getByText('Saved', { exact: true }).waitFor()
  assert.equal(await header.getByText('/', { exact: true }).count(), 0)
  for (const width of [1500, 768, 390]) {
    await page.setViewportSize({ width, height: 800 })
    const group = rename.locator('..')
    const bounds = (await group.boundingBox())!
    assert.ok(Math.abs(bounds.x + bounds.width / 2 - width / 2) < 1)
    await rename.click()
    const field = header.getByRole('textbox', { name: 'Project name' })
    await field.fill('A long project title '.repeat(9))
    const editing = (await field.locator('..').boundingBox())!
    const history = (await button(page, 'History').boundingBox())!
    const share = (await button(page, 'Share').boundingBox())!
    assert.ok(editing.x + editing.width < history.x && share.x + share.width <= width)
    await field.press('Escape')
  }
})

test('Files outline resizes, survives collapse and sidebar changes, and resets', async t => {
  const page = await editor()
  t.after(() => page.close())
  const files = page.locator('[data-tool=files]')
  const handle = files.getByRole('separator', { name: 'File outline' })
  const top = async () => (await handle.boundingBox())!.y
  await handle.waitFor()
  const from = (await handle.boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + 6)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2, from.y - 114, { steps: 8 })
  await page.mouse.up()
  assert.ok(Math.abs(await top() - from.y + 120) < 2)
  await handle.press('ArrowDown')
  const moved = await top()
  assert.ok(Math.abs(moved - from.y + 96) < 2)
  await button(page, 'Hide file outline').click()
  await handle.waitFor({ state: 'hidden' })
  await button(page, 'Show file outline').click()
  await button(page, 'Chat').click()
  await button(page, 'Files').click()
  assert.ok(Math.abs(await top() - moved) < 2)
  await page.reload()
  await handle.waitFor()
  assert.ok(Math.abs(await top() - moved) < 2)
  for (let i = 0; i < 6; i++) await handle.press('ArrowDown')
  const outline = files.locator('.quiet-scrollbar')
  await outline.getByRole('treeitem').first().waitFor()
  assert.ok(await outline.evaluate(el => el.scrollHeight === el.clientHeight))
  await page.mouse.move(650, 320)
  const color = () => outline.evaluate(el => el.ownerDocument.defaultView!.getComputedStyle(el).scrollbarColor)
  const idle = await color()
  await outline.hover()
  assert.notEqual(await color(), idle)
  assert.equal(await outline.evaluate(el => el.ownerDocument.defaultView!.getComputedStyle(el).scrollbarWidth), 'thin')
  await handle.dblclick()
  assert.equal(await page.evaluate(() => globalThis.localStorage.getItem('coltex:outline-height')), null)
})


test('Shared outline keeps breadcrumbs and highlight in sync across scroll, collapse and file switches', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const base = new URL(url).origin
  const project = await (await page.request.post(base + '/api/projects', { data: { name: 'Outline sync' } })).json()
  const filler = (tag: string) => Array.from({ length: 180 }, (_, i) => `${tag} paragraph ${i} with enough text to give the editor a scrollable height.`).join('\n')
  const main = [
    '\\documentclass{article}',
    '\\begin{document}',
    '\\section{Alpha}',
    '\\subsection{Alpha Detail}',
    filler('Alpha'),
    '\\section{Beta}',
    '\\subsection{Beta Detail}',
    filler('Beta'),
    '\\section{Gamma}',
    '\\subsection{Gamma Detail}',
    filler('Gamma'),
    '\\end{document}',
  ].join('\n')
  const chapter = '\\section{Chapter Section}\nChapter body\n'
  for (const [name, data] of [['main.tex', main], ['chapter.tex', chapter]]) {
    const res = await page.request.put(base + '/api/projects/' + project.id + '/files/' + name, {
      data, headers: { 'content-type': 'text/plain' },
    })
    assert.ok(res.ok())
  }
  await page.goto(base + '/#/project/' + project.id)
  const source = page.locator('.cm-content').first()
  await source.waitFor()
  const files = page.locator('[data-tool=files]')
  const treeitem = (name: string) => files.getByRole('treeitem', { name, exact: true })
  const breadcrumb = (name: string) => page.locator('#editor').getByRole('button', { name, exact: true })
  await treeitem('Alpha Detail').waitFor()
  await treeitem('Beta Detail').waitFor()
  await treeitem('Gamma Detail').waitFor()

  // Jumping from the outline selects the section and updates the breadcrumb.
  await treeitem('Beta').getByRole('button', { name: 'Beta', exact: true }).click()
  await treeitem('Alpha Detail').waitFor()
  await files.locator('[role=treeitem][aria-label="Beta"][aria-current="true"]').waitFor()
  assert.equal(await treeitem('Beta Detail').getAttribute('aria-current'), 'false')
  await breadcrumb('Beta').waitFor()

  // Scrolling to the next section updates both the outline highlight and breadcrumbs.
  await page.locator('.cm-scroller').evaluate(el => { el.scrollTop = el.scrollHeight; el.dispatchEvent(new Event('scroll')) })
  await files.locator('[role=treeitem][aria-label="Gamma Detail"][aria-current="true"]').waitFor()
  await breadcrumb('Gamma Detail').waitFor()
  assert.equal(await treeitem('Gamma').getAttribute('aria-current'), 'false')

  // Collapsing the outline unmounts its scroll subscriber; breadcrumbs keep updating,
  // and expanding again shows the current highlight.
  await button(page, 'Hide file outline').click()
  await files.getByRole('treeitem', { name: 'Gamma Detail', exact: true }).waitFor({ state: 'hidden' })
  await page.locator('.cm-scroller').evaluate(el => { el.scrollTop = 0; el.dispatchEvent(new Event('scroll')) })
  await breadcrumb('Alpha Detail').waitFor()
  // Put the cursor in the same section so a focus-induced read agrees with the
  // scrolled highlight before the outline is opened again.
  await page.locator('.cm-content').getByText('Alpha paragraph 0', { exact: false }).first().click()
  await breadcrumb('Alpha Detail').waitFor()
  await button(page, 'Show file outline').click()
  await treeitem('Alpha Detail').waitFor()
  assert.equal(await treeitem('Alpha Detail').getAttribute('aria-current'), 'true')
  assert.equal(await treeitem('Gamma Detail').getAttribute('aria-current'), 'false')

  // Switching files refreshes the shared outline, breadcrumbs and highlight.
  await files.getByRole('treeitem').filter({ hasText: 'chapter.tex' }).click()
  await source.getByText('Chapter body', { exact: true }).waitFor()
  await treeitem('Chapter Section').waitFor()
  await breadcrumb('Chapter Section').waitFor()
  assert.equal(await treeitem('Chapter Section').getAttribute('aria-current'), 'true')
  assert.equal(await files.getByRole('treeitem', { name: 'Gamma Detail', exact: true }).count(), 0)
  await files.getByRole('treeitem').filter({ hasText: 'main.tex' }).click()
  await source.getByText('Alpha paragraph 0', { exact: false }).waitFor()
  await treeitem('Gamma Detail').waitFor()
  await breadcrumb('Alpha Detail').waitFor()
})


test('Inserting a newline at a section end keeps the outline scroll position', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const base = new URL(url).origin
  const project = await (await page.request.post(base + '/api/projects', { data: { name: 'Outline position' } })).json()
  const sections = Array.from({ length: 30 }, (_, i) => `\\section{Section ${i}}\n${i === 0 ? 'end of zero' : `body ${i}`}`)
  const doc = ['\\documentclass{article}', '\\begin{document}', ...sections, '\\end{document}'].join('\n')
  const res = await page.request.put(base + '/api/projects/' + project.id + '/files/main.tex', {
    data: doc, headers: { 'content-type': 'text/plain' },
  })
  assert.ok(res.ok())
  await page.goto(base + '/#/project/' + project.id)
  const source = page.locator('.cm-content').first()
  await source.waitFor()
  const files = page.locator('[data-tool=files]')
  const treeitem = (name: string) => files.getByRole('treeitem', { name, exact: true })
  await treeitem('Section 0').waitFor()
  await treeitem('Section 29').waitFor()
  await source.getByText('end of zero', { exact: false }).click()
  await page.keyboard.press('End')
  await files.locator('[role=treeitem][aria-label="Section 0"][aria-current="true"]').waitFor()

  // Scroll the outline away from the current section, then press Enter at the
  // end of Section 0. The old outline had Section 1 on the cursor's new line;
  // publishing the cursor line before the shifted headings flashed Section 1
  // and its scrollIntoView pulled the outline back up.
  const outlineScroll = files.getByRole('tree').last().locator('..')
  await outlineScroll.evaluate(el => { el.scrollTop = el.scrollHeight })
  const before = await outlineScroll.evaluate(el => el.scrollTop)
  assert.ok(before > 0)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(600)
  const after = await outlineScroll.evaluate(el => el.scrollTop)
  assert.ok(Math.abs(after - before) <= 2, `outline scroll moved from ${before} to ${after}`)
  assert.equal(await treeitem('Section 0').getAttribute('aria-current'), 'true')
  assert.equal(await treeitem('Section 1').getAttribute('aria-current'), 'false')
})


test('Multi-line paste, undo and redo keep a manually scrolled outline in place', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const base = new URL(url).origin
  const project = await (await page.request.post(base + '/api/projects', { data: { name: 'Outline paste' } })).json()
  const sections = Array.from({ length: 65 }, (_, i) => `\\section{Section ${i}}\n${i === 0 ? 'end of zero' : `body ${i}`}`)
  const doc = ['\\documentclass{article}', '\\begin{document}', ...sections, '\\end{document}'].join('\n')
  const res = await page.request.put(base + '/api/projects/' + project.id + '/files/main.tex', {
    data: doc, headers: { 'content-type': 'text/plain' },
  })
  assert.ok(res.ok())
  await page.goto(base + '/#/project/' + project.id)
  const source = page.locator('.cm-content').first()
  await source.waitFor()
  const files = page.locator('[data-tool=files]')
  const treeitem = (name: string) => files.getByRole('treeitem', { name, exact: true })
  await treeitem('Section 0').waitFor()
  await treeitem('Section 64').waitFor()
  await source.getByText('end of zero', { exact: false }).click()
  await page.keyboard.press('End')
  await files.locator('[role=treeitem][aria-label="Section 0"][aria-current="true"]').waitFor()
  const outlineScroll = files.getByRole('tree').last().locator('..')
  const scrollBottom = () => outlineScroll.evaluate(el => { el.scrollTop = el.scrollHeight })
  await scrollBottom()
  let expected = await outlineScroll.evaluate(el => el.scrollTop)
  assert.ok(expected > 0)

  const paste = async (lines: number) => {
    const text = Array.from({ length: lines }, (_, i) => `pasted ${i}`).join('\n') + '\n'
    await source.evaluate((el, value) => {
      const view = el.ownerDocument.defaultView as {
        DataTransfer: new () => { setData(type: string, data: string): void }
        ClipboardEvent: new (type: string, init: { clipboardData: unknown; bubbles: boolean; cancelable: boolean }) => Event
      }
      const data = new view.DataTransfer()
      data.setData('text/plain', value)
      el.dispatchEvent(new view.ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    }, text)
    await page.waitForTimeout(500)
  }
  const held = async () => {
    const now = await outlineScroll.evaluate(el => el.scrollTop)
    assert.ok(Math.abs(now - expected) <= 2, `outline scroll moved from ${expected} to ${now}`)
    assert.equal(await treeitem('Section 0').getAttribute('aria-current'), 'true')
    assert.equal(await treeitem('Section 13').getAttribute('aria-current'), 'false')
  }

  await paste(40)
  assert.ok(await page.locator('.cm-scroller').evaluate(el => el.scrollTop) > 0, 'paste should auto-scroll the editor')
  await held()
  await page.keyboard.press('ControlOrMeta+z')
  await page.waitForTimeout(500)
  await held()
  assert.doesNotMatch(await source.innerText(), /pasted 39/)
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await page.waitForTimeout(500)
  await held()
  assert.match(await source.innerText(), /pasted 39/)

  // Restore Section 0's end for the longer paste.
  await page.keyboard.press('ControlOrMeta+z')
  await page.waitForTimeout(400)
  await source.getByText('end of zero', { exact: false }).click()
  await page.keyboard.press('End')
  await scrollBottom()
  expected = await outlineScroll.evaluate(el => el.scrollTop)
  await paste(80)
  assert.ok(await page.locator('.cm-scroller').evaluate(el => el.scrollTop) > 0, 'paste should auto-scroll the editor')
  await held()
})


test('Partial outline parsing keeps the last valid highlight and scrolling until complete', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const base = new URL(url).origin
  const project = await (await page.request.post(base + '/api/projects', { data: { name: 'Outline partial' } })).json()
  const sections = Array.from({ length: 65 }, (_, i) => `\\section{Section ${i}}\n${i === 0 ? 'end of zero' : `body ${i}`}`)
  const doc = ['\\documentclass{article}', '\\begin{document}', ...sections, '\\end{document}'].join('\n')
  const res = await page.request.put(base + '/api/projects/' + project.id + '/files/main.tex', {
    data: doc, headers: { 'content-type': 'text/plain' },
  })
  assert.ok(res.ok())
  await page.goto(base + '/#/project/' + project.id)
  const source = page.locator('.cm-content').first()
  await source.waitFor()
  const files = page.locator('[data-tool=files]')
  const treeitem = (name: string) => files.getByRole('treeitem', { name, exact: true })
  await treeitem('Section 0').waitFor()
  await treeitem('Section 64').waitFor()
  const outlineScroll = files.getByRole('tree').last().locator('..')
  const section5 = treeitem('Section 5').getByRole('button', { name: 'Section 5', exact: true })
  const crumb = page.locator('#editor').getByRole('button', { name: 'Section 0', exact: true })
  const paste = async (text: string) => {
    await source.evaluate((el, { value, heading, breadcrumb }) => {
      const view = el.ownerDocument.defaultView as {
        DataTransfer: new () => { setData(type: string, data: string): void }
        ClipboardEvent: new (type: string, init: { clipboardData: unknown; bubbles: boolean; cancelable: boolean }) => Event
      }
      const data = new view.DataTransfer()
      data.setData('text/plain', value)
      el.dispatchEvent(new view.ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
      // The DOM still has the old buttons until the first outline read.
      heading.click()
      breadcrumb.click()
    }, { value: text, heading: await section5.elementHandle(), breadcrumb: await crumb.elementHandle() })
  }
  const putCursorAtZero = async () => {
    await source.focus()
    await page.keyboard.press('ControlOrMeta+Home')
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown')
    await page.keyboard.press('End')
    await files.locator('[role=treeitem][aria-label="Section 0"][aria-current="true"]').waitFor()
  }
  const scrollBottom = () => outlineScroll.evaluate(el => { el.scrollTop = el.scrollHeight })
  const held = async (expected: number) => {
    const now = await outlineScroll.evaluate(el => el.scrollTop)
    assert.ok(Math.abs(now - expected) <= 2, `outline scroll moved from ${expected} to ${now}`)
    assert.equal(await treeitem('Section 0').getAttribute('aria-current'), 'true')
    assert.equal(await treeitem('Section 64').getAttribute('aria-current'), 'false')
  }
  const waitComplete = async () => {
    // Give the debounced outline read a chance to publish Partial first; then
    // wait for its active retry to reach Complete.
    await page.waitForTimeout(150)
    await files.getByText('Partial', { exact: true }).waitFor({ state: 'hidden', timeout: 15_000 })
  }

  await putCursorAtZero()
  await scrollBottom()
  const expected = await outlineScroll.evaluate(el => el.scrollTop)
  assert.ok(expected > 0)

  // A large, complex paste exceeds the incremental parse budget, so the
  // outline projection returns Partial with the previous headings first.
  const complex = Array.from({ length: 1500 }, (_, i) => [
    '\\begin{itemize}',
    `\\item \\textbf{Bold ${i}} with \\emph{italic ${i}} and $a_${i}^2 + b_${i} = \\frac{1}{2}$ and \\cite{ref${i}}.`,
    '\\end{itemize}',
  ].join('\n')).join('\n') + '\n'
  // On a fast CPU the parser can finish before the outline's first 100 ms
  // read. Slow only the initial paste so this test actually exercises Partial.
  const cdp = await context.newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 3 })
  // Observe both controls in the same frame, even if Partial is short-lived.
  const blocked = page.waitForFunction(([heading, breadcrumb]) =>
    heading.disabled && breadcrumb.disabled && heading.ownerDocument.querySelector('[data-tool=files] [title*="outline may be incomplete"]'),
    [await section5.elementHandle(), await crumb.elementHandle()], { timeout: 5000 })
  try {
    await Promise.all([blocked, paste(complex)])
  } finally {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
    await cdp.detach()
  }
  await held(expected)
  await waitComplete()
  await held(expected)
  assert.ok(await section5.isEnabled())
  assert.ok(await crumb.isEnabled())
  assert.equal((await page.locator('.cm-lineNumbers .cm-activeLineGutter').innerText()).trim(), '4504')
  assert.ok(await page.locator('.cm-scroller').evaluate(el => el.scrollTop) > 0, 'paste should auto-scroll the editor')

  const section5Line = async () => {
    await section5.click()
    await page.locator('.cm-activeLine').filter({ hasText: '\\section{Section 5}' }).waitFor()
    return Number((await page.locator('.cm-lineNumbers .cm-activeLineGutter').innerText()).trim())
  }
  // Complete projection positions are now active: jumping to Section 5 lands
  // on its shifted heading after the pasted lines.
  const pastedLine = await section5Line()
  assert.equal(pastedLine, 4513)

  // Undo and redo the paste from Section 0's end; the outline stays scrolled
  // to the bottom through Partial → Complete each time, and the heading lines
  // follow the document back and forth.
  await putCursorAtZero()
  await scrollBottom()
  const afterPasteScroll = await outlineScroll.evaluate(el => el.scrollTop)
  await page.keyboard.press('ControlOrMeta+z')
  await waitComplete()
  await held(afterPasteScroll)
  const undoneLine = await section5Line()
  assert.equal(undoneLine, 13)
  await putCursorAtZero()
  await scrollBottom()
  const afterUndoScroll = await outlineScroll.evaluate(el => el.scrollTop)
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await waitComplete()
  await held(afterUndoScroll)
  const redoneLine = await section5Line()
  assert.equal(redoneLine, pastedLine)
})

test('the editor and PDF recover their split after phone and tablet widths', async t => {
  const page = await editor()
  t.after(() => page.close())
  const resize = async (width: number) => {
    await page.setViewportSize({ width, height: 900 })
    await page.locator('#workspace').evaluate(el => new Promise<void>(resolve => {
      const view = el.ownerDocument.defaultView!
      view.requestAnimationFrame(() => view.requestAnimationFrame(() => resolve()))
    }))
  }
  const widths = () => page.locator('#workspace').evaluate(el => {
    const width = (id: string) => el.ownerDocument.getElementById(id)?.offsetWidth ?? 0
    return { sidebar: width('sidebar'), workspace: width('workspace'), editor: width('editor'), preview: width('preview') }
  })
  await resize(1440)
  const source = await page.locator('.cm-content').first().elementHandle()
  const preview = await page.locator('.pdfViewer').first().elementHandle()
  const divider = (await page.locator('#editor').boundingBox())!
  const edge = divider.x + divider.width
  await page.mouse.move(edge, 360)
  await page.mouse.down()
  await page.mouse.move(edge + 90, 360, { steps: 5 })
  await page.mouse.up()
  const initial = await widths()
  assert.ok(initial.editor > initial.preview + 150, JSON.stringify(initial))
  for (const narrow of [390, 768, 959, 320]) {
    await resize(narrow)
    const phone = await widths()
    assert.ok(phone.workspace > 0 && phone.editor === phone.workspace && phone.preview === 0, JSON.stringify(phone))
    if (narrow === 959) {
      await resize(960)
      const tight = await widths()
      assert.ok(tight.editor >= 280 && tight.preview >= 280, JSON.stringify(tight))
    }
    await resize(1440)
    const restored = await widths()
    assert.ok(Math.abs(restored.editor - initial.editor) <= 1 &&
      Math.abs(restored.preview - initial.preview) <= 1 && restored.sidebar === initial.sidebar, JSON.stringify(restored))
  }
  assert.ok(await source!.evaluate(node => node.isConnected))
  assert.ok(await preview!.evaluate(node => node.isConnected))
})

test('single-pane and detached PDF views survive switching between phone and desktop', async t => {
  const isolated = await browser.newContext({
    storageState: { cookies: await context.cookies(), origins: [] }, viewport: { width: 390, height: 844 }, locale: 'en-US',
  })
  t.after(() => isolated.close())
  const page = await isolated.newPage()
  page.setDefaultTimeout(8000)
  await page.goto(url)
  await page.locator('.cm-content').first().waitFor()
  const resize = (width: number) => page.setViewportSize({ width, height: 844 })
  const view = async (label: string) => {
    await button(page, 'View').click()
    await page.getByRole('menuitemradio', { name: label, exact: true }).click()
  }
  const single = async (visible: 'editor' | 'preview') => {
    const hidden = visible === 'editor' ? 'preview' : 'editor'
    await page.locator('#' + hidden).waitFor({ state: 'hidden' })
    await page.locator('#' + visible).waitFor()
    const width = (await page.locator('#' + visible).boundingBox())!.width
    assert.ok(width >= (await page.locator('#workspace').boundingBox())!.width - 2)
  }
  await single('editor')
  await resize(1440)
  await button(page, 'Find in PDF').waitFor()
  for (const mode of ['preview', 'editor'] as const) {
    await view(mode === 'preview' ? 'PDF only' : 'Editor only')
    await single(mode)
    await resize(390)
    await single(mode)
    await resize(1440)
    await single(mode)
  }
  await view('Editor & PDF')
  await button(page, 'Find in PDF').waitFor()
  const pdf = await detach(page)
  await resize(390)
  await single('editor')
  await resize(1440)
  await single('editor')
  await button(pdf, 'Find in PDF').waitFor()
  await button(page, 'Show the PDF here').click()
  await button(page, 'Find in PDF').waitFor()
  await page.locator('#editor').waitFor()
})

test('left tools keep the editor and PDF in place after resizing and all three history headers line up', async t => {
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
  const source = await page.locator('#editor').boundingBox()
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
    assert.equal(bounds.width, width)
    assert.deepEqual(await page.locator('#editor').boundingBox(), source)
    assert.deepEqual(await preview.boundingBox(), pdf)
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

test('History shows timestamps for both ends, including a previous version beyond the page', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const versions = ['a', 'b', 'c'].map((key, i) => ({
    id: key.repeat(40), parent: i === 2 ? null : (i ? 'c' : 'b').repeat(40),
    at: new Date(Date.UTC(2026, 9, 20, 12, 0, 30 - i)).toISOString(),
    kind: 'commit', message: 'Snapshot ' + key, authors: [], labels: [], changes: [],
  }))
  await page.route('**/history?limit=50', r => r.fulfill({ json: { versions: versions.slice(0, 2), more: true } }))
  await page.route('**/history/' + versions[2]!.id, r => r.fulfill({ json: versions[2] }))
  await page.route('**/history/*/compare*', r => r.fulfill({ json: { changes: [] } }))
  await page.goto(url)
  await button(page, 'History').click()
  await page.getByText('Snapshot b', { exact: true }).click()
  const header = page.locator('section h2')
  const check = async (from: number, to: number) => {
    const pair = [versions[from]!, versions[to]!]
    await header.locator(`time[datetime="${pair[0]!.at}"]`).first().waitFor()
    assert.deepEqual(await header.locator('time').evaluateAll(els => els.map(el => el.getAttribute('datetime'))), pair.map(v => v.at))
    assert.deepEqual(await header.locator('code').allTextContents(), pair.map(v => v.id.slice(0, 7)))
  }
  assert.equal(await page.getByRole('radio', { name: 'From previous' }).getAttribute('aria-checked'), 'true')
  await check(2, 1)
  await page.getByRole('radio', { name: 'To current' }).click()
  await check(1, 0)
  await page.getByText('Snapshot a', { exact: true }).click()
  await check(0, 0)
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
  const badge = button(page, 'Review').getByText('1', { exact: true })
  await badge.waitFor()
  const bounds = (await badge.boundingBox())!
  assert.equal(bounds.width, bounds.height, 'a single-digit notification is circular')
  assert.equal(await badge.evaluate(el => el.ownerDocument.defaultView!.getComputedStyle(el).justifyContent), 'center')
  await button(page, 'Chat').click()
  assert.equal(await chat.inputValue(), 'Unsent text')
  await source.click()
  await button(page, 'Review').click()
  await review.getByText('Check wording').click()
  assert.ok(await source.evaluate(el => el.ownerDocument.getSelection()?.toString().trim()))
})

test('Review ignores a slow response after a newer overview has arrived', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const delayed = Promise.withResolvers<void>()
  t.after(() => delayed.resolve())
  let first = true
  await page.route('**/projects/*/review', async route => {
    const old = first
    first = false
    if (old) await delayed.promise
    const change = { id: 'change', docId: 'chapter', path: 'chapter.tex', type: 'insert', line: 1,
      text: 'Newest change', userId: 'owner', name: 'Owner', at: new Date().toISOString() }
    await route.fulfill({ json: { changes: old ? [] : [change], threads: [], users: {}, trackChanges: { everyone: false, users: [] } } })
  })
  const started = page.waitForRequest(r => r.url().endsWith('/review'))
  await page.goto(url)
  await page.locator('.cm-content').first().waitFor()
  await started
  await button(page, 'Review').click()
  await page.getByRole('tab', { name: /All files/ }).click()
  const latest = page.locator('[data-review-list]').getByText('Newest change', { exact: false })
  await latest.waitFor()
  const response = page.waitForResponse(r => r.url().endsWith('/review'))
  delayed.resolve()
  await (await response).finished()
  await page.waitForTimeout(200)
  assert.equal(await latest.count(), 1)
})

test('Review keeps resolved comments at the bottom with separate scrolling and inline composers', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const base = new URL(url).origin
  const project = await (await page.request.post(base + '/api/projects', { data: { name: 'Review layout' } })).json()
  const threads = base + '/api/projects/' + project.id + '/review/threads'
  await page.goto(base + '/#/project/' + project.id)
  const source = page.locator('.cm-content[contenteditable=true]').first()
  await source.getByText('ColTex!', { exact: false }).first().click({ clickCount: 3 })
  await page.keyboard.press('ControlOrMeta+Alt+m')
  const review = page.locator('[data-tool="review"]')
  const draft = review.getByPlaceholder('Add a comment…')
  await draft.fill('Please check this sentence.')
  const sent = page.waitForRequest(r => r.url() === threads && r.method() === 'POST')
  await review.getByRole('button', { name: 'Comment', exact: true }).click()
  const data = (await sent).postDataJSON()
  const reply = review.getByPlaceholder('Reply…')
  await reply.waitFor()
  const send = review.getByRole('button', { name: 'Send reply' })
  // The thread moves as the draft collapses. Measure both controls in the same frame.
  const [initial, icon] = await reply.or(send).evaluateAll(controls => controls.map(el => {
    const { y, height } = el.getBoundingClientRect()
    return { y, height }
  }))
  assert.ok(initial && icon)
  assert.ok(Math.abs(initial.y + initial.height / 2 - icon.y - icon.height / 2) < 1)
  assert.equal(await reply.evaluate(el => el.ownerDocument.defaultView!.getComputedStyle(el).resize), 'none')
  await reply.fill('Looks good.')
  await reply.press('Shift+Enter')
  await reply.pressSequentially('One detail.')
  assert.ok((await reply.boundingBox())!.height > initial.height)
  await reply.press('Enter')
  const posted = review.locator('p').filter({ hasText: 'One detail.' })
  await posted.waitFor()
  assert.equal(await posted.textContent(), 'Looks good.\nOne detail.')
  await review.getByRole('button', { name: 'Message actions' }).nth(1).click()
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  const editing = review.getByPlaceholder('Edit')
  assert.equal(await editing.inputValue(), 'Looks good.\nOne detail.')
  await editing.fill('Edited reply.')
  await review.getByRole('button', { name: 'Save', exact: true }).click()
  await review.getByText('Edited reply.').waitFor()
  const remove = review.getByRole('button', { name: 'Delete thread', exact: true })
  await remove.click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click()
  await review.getByRole('button', { name: 'Resolve', exact: true }).click()
  const toggle = review.getByRole('button', { name: /Resolved comments/ })
  const bottom = async () => {
    await toggle.waitFor()
    const panel = (await review.boundingBox())!
    const item = (await toggle.boundingBox())!
    assert.ok(Math.abs(panel.y + panel.height - item.y - item.height) <= 2)
  }
  await bottom()
  await toggle.click()
  await review.getByRole('button', { name: 'Reopen' }).click()
  await review.getByText('Edited reply.').waitFor()
  await toggle.waitFor({ state: 'hidden' })

  for (let i = 0; i < 8; i++) {
    const created = await page.request.post(threads, { data: { ...data, content: 'Another comment ' + i } })
    assert.ok(created.ok())
    if (i < 5) {
      const { id } = await created.json()
      assert.ok((await page.request.post(threads + '/' + id + '/resolve', { data: { resolved: true } })).ok())
    }
  }
  await page.setViewportSize({ width: 1210, height: 570 })
  await page.reload()
  await button(page, 'Find in PDF').waitFor()
  if (!await review.isVisible()) await button(page, 'Review').click()
  await bottom()
  await toggle.click()
  const resolved = review.locator('[data-slot=collapsible-content]')
  await resolved.getByRole('button', { name: 'Reopen' }).last().waitFor()
  const open = review.locator('[data-review-list]')
  assert.ok(await open.evaluate(el => el.scrollHeight > el.clientHeight))
  assert.ok(await resolved.evaluate(el => el.scrollHeight > el.clientHeight && el.clientHeight > 60))
  const beforeScroll = await open.evaluate(el => el.scrollTop)
  await resolved.evaluate(el => { el.scrollTop = el.scrollHeight })
  assert.ok(await resolved.evaluate(el => el.scrollTop > 0))
  assert.equal(await open.evaluate(el => el.scrollTop), beforeScroll)
  await toggle.click()
  await review.getByRole('tab', { name: /All files/ }).click()
  await bottom()
  await review.getByRole('tab', { name: /This file/ }).click()
  await remove.first().click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click()
  await page.getByRole('alertdialog').waitFor({ state: 'hidden' })
  await open.locator('[data-focused]').nth(3).waitFor({ state: 'detached' })
  assert.equal(await open.locator('[data-focused]').count(), 3)
})

test('settings center the page spinner below the header and any tabs while a page downloads', async t => {
  for (const [route, asset, component] of [['settings', 'account', 'AccountSettingsPage'], ['admin/users', 'users', 'AdminUsersPage']] as const) {
    const page = await context.newPage()
    t.after(() => page.close())
    await page.emulateMedia({ reducedMotion: 'reduce' })
    let resume!: () => void
    const pending = new Promise<void>(resolve => { resume = resolve })
    let intercepted = false
    await page.route(`**/assets/${asset}-*.js`, async route => {
      // A startup icon can share the users- prefix. Only delay the lazy page.
      const file = path.basename(new URL(route.request().url()).pathname)
      const code = await fs.readFile(path.join('apps/web/dist/assets', file), 'utf8')
      if (code.includes(component)) {
        intercepted = true
        await pending
      }
      await route.continue()
    })
    const spinner = page.locator('main [data-page-loading] [data-slot=spinner]')
    try {
      await page.goto(new URL(url).origin + '/#/' + route, { waitUntil: 'domcontentloaded' })
      await spinner.waitFor()
      for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
        await page.setViewportSize(viewport)
        const [dx, dy] = await spinner.evaluate(el => {
          const area = el.closest('main')!.querySelector('header + div')!.getBoundingClientRect()
          const tabs = el.closest('[data-page-loading]')!.parentElement!.querySelector(':scope > nav')
          const top = tabs?.getBoundingClientRect().bottom ?? area.top
          const box = el.getBoundingClientRect()
          return [box.x + box.width / 2 - (area.left + area.right) / 2, box.y + box.height / 2 - (top + area.bottom) / 2] as const
        })
        assert.ok(Math.abs(dx) < 1 && Math.abs(dy) <= 3, JSON.stringify({ route, viewport, dx, dy }))
      }
    } finally {
      resume()
    }
    await spinner.waitFor({ state: 'hidden' })
    assert.ok(intercepted, `Delayed ${component}`)
  }
})

test('closed menus, dialogs and mobile navigation release the page without an animation event', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  await page.goto(new URL(url).origin + '/#/')
  await page.addStyleTag({ content: '[data-state="closed"] { animation-play-state: paused !important }' })
  await page.getByRole('button', { name: /author@example\.test/ }).click()
  await page.getByRole('menu').waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('menu').waitFor({ state: 'detached' })
  await page.setViewportSize({ width: 390, height: 844 })
  await button(page, 'Toggle Sidebar').click()
  await page.getByRole('dialog').waitFor()
  await page.keyboard.press('Escape')
  await button(page, 'New project').click()
  await page.getByRole('combobox', { name: 'Field' }).click()
  await page.getByRole('listbox').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('#project-name').click()
  await page.keyboard.press('Escape')
  await button(page, 'New project').click({ trial: true })
})

test('project and template imports keep the latest ZIP and the submit button in view', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto(new URL(url).origin + '/#/')
  for (const template of [false, true]) {
    await button(page, template ? 'New project' : 'Import').click()
    if (template) await page.getByRole('button', { name: /Import template/ }).click()
    const dialog = page.getByRole('dialog', { name: template ? 'Import template' : 'Import a project' })
    for (const name of ['first', 'manuscript'.repeat(9), 'last']) {
      await dialog.locator('input[type=file]').setInputFiles({ name: name + '.zip', mimeType: 'application/zip', buffer: Buffer.from('PK') })
      await dialog.getByText(name + '.zip', { exact: true }).waitFor()
      assert.equal(await dialog.locator(template ? '#import-template-name' : '#import-name').inputValue(), name)
      assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth))
      await dialog.getByRole('button', { name: 'Import', exact: true }).click({ trial: true })
    }
    await dialog.getByRole('button', { name: 'Cancel' }).click()
  }
})

test('phone layouts keep project creation actions and every overview range reachable', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  await page.setViewportSize({ width: 320, height: 568 })
  const origin = new URL(url).origin
  await page.goto(origin + '/#/')
  await button(page, 'New project').click()
  const dialog = page.getByRole('dialog')
  const field = dialog.getByRole('combobox', { name: 'Field' })
  await field.click()
  await page.getByRole('option', { name: 'General', exact: true }).click()
  await page.locator('#project-name').fill('Responsive layout')
  for (const viewport of [{ width: 320, height: 568 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport)
    await dialog.getByRole('button', { name: 'Create project' }).click({ trial: true })
    for (const control of [dialog, dialog.getByRole('heading'), button(page, 'Create project')]) {
      const rect = (await control.boundingBox())!
      assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= viewport.width && rect.y + rect.height <= viewport.height)
    }
    assert.equal(await field.innerText(), 'General')
  }
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto(origin + '/#/admin')
  const ranges = page.getByRole('tablist').getByRole('tab')
  await ranges.first().waitFor()
  assert.equal(await ranges.count(), 5)
  for (const tab of await ranges.all()) {
    const box = (await tab.boundingBox())!
    assert.ok(box.x >= 0 && box.x + box.width <= 320)
    await tab.click()
    assert.equal(await tab.getAttribute('aria-selected'), 'true')
  }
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
  await git.getByText('No tokens yet', { exact: true }).waitFor()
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

test('admin settings: profile photo upload, replace and remove are anchored on the avatar', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  await page.goto(new URL(url).origin + '/#/settings')
  const upload = button(page, 'Upload photo')
  await upload.locator('.lucide-camera').waitFor()
  const file = { name: 'test.png', mimeType: 'image/png', buffer: await upload.screenshot() }
  const pick = async (trigger: ReturnType<typeof button>) => {
    const chooser = page.waitForEvent('filechooser')
    const uploaded = page.waitForResponse(r => r.url().endsWith('/api/me/avatar'))
    await trigger.click()
    await (await chooser).setFiles(file)
    assert.equal((await uploaded).status(), 200)
  }
  await pick(upload)
  const change = button(page, 'Change photo')
  await change.locator('img').waitFor()
  await change.click()
  await pick(page.getByRole('menuitem', { name: 'Change photo' }))
  await change.click()
  await page.getByRole('menuitem', { name: 'Remove photo' }).click()
  await upload.waitFor()
})

test('admin settings: the live clock advances between polls without refreshing resource data', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  let polls = 0
  page.on('request', r => { if (r.url().endsWith('/api/admin/stats')) polls++ })
  await page.clock.install()
  await page.goto(new URL(url).origin + '/#/admin')
  const clock = page.locator('time').filter({ hasText: 'Live' })
  await clock.waitFor()
  const start = await clock.innerText()
  const lastPoll = await clock.locator('..').getAttribute('title')
  assert.match(lastPoll!, /updated/)
  await page.clock.fastForward(1100)
  assert.notEqual(await clock.innerText(), start)
  assert.equal(await clock.locator('..').getAttribute('title'), lastPoll)
  assert.equal(polls, 1)
})

// A long or constrained menu may flip, but must stay clear of its trigger.
async function adminMenu(page: Page, name: string) {
  await page.getByRole('combobox', { name, exact: true }).click()
  const trigger = page.locator('[data-admin-trigger][aria-expanded=true]')
  const menu = page.getByRole('listbox')
  await menu.waitFor()
  await menu.evaluate(async el => { await Promise.allSettled(el.getAnimations().map((a: { finished: Promise<unknown> }) => a.finished)) })
  const side = await menu.getAttribute('data-side')
  const a = (await trigger.boundingBox())!
  const b = (await menu.boundingBox())!
  assert.ok(b.y >= 0 && b.y + b.height <= page.viewportSize()!.height + 1)
  assert.ok(side === 'top' ? b.y + b.height <= a.y + 1 : b.y >= a.y + a.height - 1)
  const angle = await trigger.locator('svg').last().evaluate(el => el.ownerDocument.defaultView!.getComputedStyle(el).rotate)
  assert.equal(angle === '180deg', side === 'top')
  return side
}

test('admin settings: invitations can be created, found and revoked on a narrow screen', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  await page.goto(new URL(url).origin + '/#/admin/invites')
  const email = 'invited-person-with-long-email@university.example.test'
  await page.locator('#invite-email').fill(email)
  for (const name of ['Role', 'AI group']) {
    assert.equal(await adminMenu(page, name), 'bottom')
    await page.keyboard.press('Escape')
  }
  await adminMenu(page, 'Expires')
  await page.getByRole('option', { name: 'In 1 day' }).click()
  const sent = page.waitForRequest(r => r.url().endsWith('/api/admin/invites') && r.method() === 'POST')
  await button(page, 'Create link').click()
  assert.equal((await sent).postDataJSON().expiresInDays, 1)
  await page.getByText('Invitation link', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  const search = page.getByRole('searchbox', { name: 'Search' })
  await search.fill('missing-address')
  await page.getByText('No results', { exact: true }).waitFor()
  await search.fill('Invited-person')
  const row = page.getByRole('row').filter({ hasText: email })
  await row.waitFor()
  const form = await page.locator('form:has(#invite-email)').boundingBox()
  const record = await row.boundingBox()
  assert.ok(form && record && form.x + form.width < record.x)
  await page.setViewportSize({ width: 390, height: 720 })
  assert.ok(await row.evaluate(el => el.closest('table')!.scrollWidth <= el.closest('table')!.parentElement!.clientWidth))
  await row.getByRole('button', { name: 'Revoke' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Revoke' }).click()
  await row.waitFor({ state: 'detached' })
})

test('admin settings: WebDAV setup is visible and only shows the recovery hint when entering a password', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const config = { url: '', username: '', hasPassword: false, encrypted: false, schedule: 'off', hour: 9, weekday: 1, keep: 14, timeZone: 'UTC' }
  const storage = { driver: 'local', location: '/data/projects' }
  const calls: string[] = []
  await page.route('**/api/admin/backup**', r => {
    calls.push(r.request().method())
    return r.fulfill({ json: { storage, config, nextRun: null, runs: [] } })
  })
  await page.goto(new URL(url).origin + '/#/admin/backups')
  await page.locator('#dav-url').waitFor()
  assert.ok(await button(page, 'Back up now').isDisabled())
  assert.equal(await page.getByText(/operations\.md|AES-256/).count(), 0)
  assert.equal(await page.locator('#encryption-hint').count(), 0)
  await page.locator('#dav-url').fill('https://storage.example.test/dav/')
  await page.locator('#dav-encryption').fill('draft password')
  await page.locator('#encryption-hint').waitFor()
  await page.locator('#dav-encryption').fill('')
  assert.equal(await page.locator('#encryption-hint').count(), 0)
  assert.deepEqual(calls, ['GET'])
})

test('admin settings: WebDAV menus follow space and saving a schedule preserves stored passwords', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const config = { url: 'https://storage.example.test/dav/', username: 'user', hasPassword: true, encrypted: true,
    keep: 14, schedule: 'off', hour: 9, weekday: 1, timeZone: 'UTC' }
  const storage = { driver: 'local', location: '/data/projects' }
  const patches: Record<string, unknown>[] = []
  await page.route('**/api/admin/backup', r => {
    if (r.request().method() === 'PUT') {
      patches.push(r.request().postDataJSON())
      Object.assign(config, patches.at(-1))
      return r.fulfill({ json: config })
    }
    return r.fulfill({ json: { storage, config, nextRun: null, runs: [] } })
  })
  await page.goto(new URL(url).origin + '/#/admin/backups')
  await page.getByText('No backups yet', { exact: true }).waitFor()
  const form = await page.locator('[data-setting="webdav"]').boundingBox()
  const list = await page.locator('[data-setting="backups"]').boundingBox()
  assert.ok(form && list && form.x + form.width < list.x)
  assert.equal(await adminMenu(page, 'Keep'), 'bottom')
  await page.getByRole('option', { name: 'Latest 30 backups' }).click()
  await adminMenu(page, 'Schedule')
  await page.getByRole('option', { name: 'Every week' }).click()
  await adminMenu(page, 'Day')
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1360, height: 510 })
  assert.equal(await adminMenu(page, 'Time'), 'top')
  await page.keyboard.press('Escape')
  assert.ok(await button(page, 'Back up now').isDisabled())
  await button(page, 'Save').click()
  await page.getByText('Backup settings saved').waitFor()
  assert.equal(patches.length, 1)
  assert.equal(patches[0]!.keep, 30)
  assert.equal(patches[0]!.schedule, 'weekly')
  assert.ok(!('password' in patches[0]!) && !('encryptionPassword' in patches[0]!))
  assert.ok(await button(page, 'Back up now').isEnabled())
  assert.equal(await page.locator('#dav-url').inputValue(), config.url)
  assert.equal(await page.getByRole('combobox', { name: 'Keep' }).innerText(), 'Latest 30 backups')
  await page.setViewportSize({ width: 390, height: 720 })
  await adminMenu(page, 'Keep')
  await page.keyboard.press('Escape')
  assert.ok(await page.locator('body').evaluate(el => el.scrollWidth <= el.clientWidth))
})

test('AI skills shares the Agent composer, turn rail, follow-ups and responsive usage display', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const model = { provider: 'test', id: 'quick', name: 'Quick', contextWindow: 8000, reasoning: true, thinkingLevels: ['off', 'high'] }
  await page.route('**/api/ai/status', r => r.fulfill({ json: {
    available: true, model, models: [model], thinkingLevel: 'off', auto: { on: false, available: false }, web: true,
  } }))
  await page.route('**/api/me/ai/skills', r => r.fulfill({ json: [] }))
  const empty = { id: 'empty', running: false, items: [], changes: { files: [] } }
  const history = {
    ...empty, id: 'sample', title: 'Polish my abstract', contextTokens: 1200, conversationTokens: 4200,
    lastRequestCache: { read: 90, input: 100 }, lastRequestOutputRate: 33,
    items: Array.from({ length: 10 }, (_, i) => [
      { kind: 'user', id: 'q' + i, text: 'Edit paragraph ' + (i + 1), attachments: [] },
      { kind: 'assistant', id: 'a' + i, text: 'Keep the key result. Clarify the scope.' },
    ]).flat(),
  }
  let active = false
  await page.route('**/api/me/ai/skill-chat/events', r => r.fulfill({
    contentType: 'text/event-stream',
    body: 'data: ' + JSON.stringify({ type: 'snapshot', state: active ? history : empty }) + '\n\n',
  }))
  let resets = 0
  await page.route('**/api/me/ai/skill-chat/reset', r => {
    resets++
    active = false
    return r.fulfill({ json: empty })
  })
  const requests: { text: string; quotes?: unknown[] }[] = []
  await page.route('**/api/me/ai/skill-chat/messages', r => {
    requests.push(r.request().postDataJSON())
    return requests.length === 1 ? r.fulfill({ status: 503, json: { error: 'Try later' } }) : r.fulfill({ status: 202, json: { ok: true } })
  })
  await page.goto(new URL(url).origin + '/#/settings/skills')
  const composer = page.getByRole('textbox', { name: 'Agent' })
  const suggestion = page.getByRole('button', { name: /Help me write a skill/ })
  await suggestion.waitFor()
  const stats = page.locator('[data-conversation-stats]')
  await stats.getByText('0 tokens').waitFor()
  assert.ok((await suggestion.boundingBox())!.y < (await composer.boundingBox())!.y)
  await suggestion.click()
  assert.match(await composer.inputValue(), /polishing/)
  assert.equal(requests.length, 0)
  assert.ok(await composer.locator('..').getByRole('button', { name: 'Model' }).isVisible())
  await button(page, 'Model').click()
  await page.getByText('Thinking', { exact: true }).waitFor()
  assert.equal(await page.getByRole('switch', { name: 'Web search' }).count(), 0)
  assert.equal(await page.getByRole('radiogroup', { name: 'Permissions' }).count(), 0)
  await page.keyboard.press('Escape')
  await composer.press('Enter')
  await page.getByText('Try later').waitFor()
  assert.match(await composer.inputValue(), /polishing/)
  active = true
  await page.reload()
  await stats.getByText('33 tok/s').waitFor()
  assert.match(await stats.innerText(), /4.2k tokens/)
  assert.match(await stats.innerText(), /Cache 90%/)
  assert.ok((await stats.boundingBox())!.y > (await button(page, 'Send').boundingBox())!.y)
  const rail = page.getByRole('navigation', { name: 'Conversation turns' })
  await rail.getByRole('button', { name: /^1 · / }).click()
  await rail.getByRole('button', { name: /^10 · / }).click()
  const reply = page.locator('[data-agent-reply=a9] p')
  await reply.evaluate(el => {
    const range = el.ownerDocument.createRange()
    range.setStart(el.firstChild!, 5)
    range.setEnd(el.firstChild!, 19)
    el.ownerDocument.getSelection()!.removeAllRanges()
    el.ownerDocument.getSelection()!.addRange(range)
  })
  await button(page, 'Follow up').click()
  await button(page, 'Remove quote').waitFor()
  await composer.fill('How?')
  await composer.press('Enter')
  await button(page, 'Remove quote').waitFor({ state: 'hidden' })
  assert.deepEqual(requests[1]?.quotes, [{ replyId: 'a9', text: 'the key result' }])
  await page.setViewportSize({ width: 390, height: 760 })
  await button(page, 'Create with AI').click()
  await button(page, 'Context').click()
  await page.getByRole('dialog', { name: 'Context' }).getByText('33 tok/s').waitFor()
  await page.keyboard.press('Escape')
  await composer.fill('Keep my draft')
  await button(page, 'All skills').click()
  await button(page, 'Create with AI').click()
  assert.equal(await composer.inputValue(), 'Keep my draft')
  assert.ok(await page.locator('body').evaluate(el => el.scrollWidth <= el.clientWidth))
  await button(page, 'New chat').click()
  await button(page, 'Cancel').click()
  assert.equal(resets, 0)
  await button(page, 'New chat').click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'New chat' }).click()
  await suggestion.waitFor()
  assert.equal(await composer.inputValue(), '')
  assert.equal(resets, 1)
})

test('Agent keeps the prompts above the composer, centers the actions and shares the width of all left tools', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  await page.route('**/api/ai/status', route => route.fulfill({ json: {
    available: true, model: null, models: [], thinkingLevel: 'off', auto: { on: false }, web: false,
  } }))
  await page.route('**/api/ai/permission', r => r.fulfill({ json: { permission: 'auto' } }))
  await page.route('**/ai/session/events', route => route.fulfill({
    contentType: 'text/event-stream',
    body: 'data: ' + JSON.stringify({ type: 'snapshot', state: { running: false, items: [], changes: { files: [] } } }) + '\n\n',
  }))
  await page.goto(url)
  await button(page, 'Find in PDF').waitFor()
  const agent = button(page, 'Agent')
  await agent.locator('.lucide-bot').waitFor()
  const layout = () => Promise.all(['[data-tool]', '#editor', '#preview'].map(selector => page.locator(selector).boundingBox()))
  const initial = await layout()
  await agent.click()
  const labels = await page.locator('.editor-rail button').evaluateAll(els => els.slice(0, 6).map(el => el.getAttribute('aria-label')))
  assert.deepEqual(labels, ['Files', 'Search', 'References', 'Review', 'Chat', 'Agent'])
  const panel = page.locator('[data-tool="ai"]')
  const heading = panel.getByText('What are we working on?')
  await heading.waitFor()
  await panel.getByText('Auto', { exact: true }).locator('svg.lucide-shield').waitFor()
  assert.deepEqual(await layout(), initial)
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
  const edge = bounds.x + bounds.width
  await page.mouse.move(edge, 300)
  await page.mouse.down()
  await page.mouse.move(edge + 80, 300, { steps: 5 })
  await page.mouse.up()
  const wider = await layout()
  assert.ok(wider[0]!.width > bounds.width + 65)
  for (const name of ['Files', 'Search', 'References', 'Review', 'Chat', 'Agent']) {
    await button(page, name).click()
    assert.deepEqual(await layout(), wider, name)
  }
  assert.match(await composer.inputValue(), /missing labels/)
  await agent.click()
  await page.locator('[data-tool]').waitFor({ state: 'hidden' })
  await button(page, 'Files').click()
  assert.ok(Math.abs((await layout())[0]!.width - wider[0]!.width) < 1)
})

test('Agent keeps saved permissions separate from web review and navigates long conversations by turn', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const model = { provider: 'test', id: 'quick', name: 'Quick', contextWindow: 8000, reasoning: false, thinkingLevels: ['off'] }
  await page.route('**/api/ai/status', r => r.fulfill({ json: {
    available: true, model, models: [model], thinkingLevel: 'off', auto: { on: false, available: false }, web: false,
  } }))
  let writes = 0
  await page.route('**/api/ai/permission', r => {
    if (r.request().method() === 'PUT') writes++
    return r.fulfill({ json: { permission: 'auto' } })
  })
  const title = 'Review the literature and verify the complete bibliography'
  const items = Array.from({ length: 25 }, (_, i) => [
    { kind: 'user', id: 'u' + i, text: 'Question ' + (i + 1), attachments: [] },
    { kind: 'assistant', id: 'a' + i, text: 'Here is an example.\n\n```tex\n' + 'word'.repeat(30) + '\n```' },
  ]).flat()
  const applied = [
    { kind: 'changes', id: 'diff', files: [{ kind: 'modified', path: 'chapter.tex', added: 2, removed: 1 }] },
    { kind: 'notice', id: 'done', level: 'success', text: 'Applied changes to chapter.tex. Build: 0 → 0 errors.' },
  ]
  await page.route('**/ai/session/events', r => r.fulfill({
    contentType: 'text/event-stream',
    body: 'data: ' + JSON.stringify({ type: 'snapshot', state: {
      id: 'one', title, running: false, webUsed: true, items: [...items, ...applied], changes: { files: [] },
      lastApplied: { noticeId: 'done', files: ['chapter.tex'], snapshot: 'before', at: new Date().toISOString() },
    } }) + '\n\n',
  }))
  await page.route('**/ai/conversations', r => r.fulfill({ json: [title, 'Methods'].map((name, index) => ({
    id: index ? 'two' : 'one', current: !index, title: name, updatedAt: new Date().toISOString(), messages: items.length,
  })) }))
  await page.goto(url)
  await button(page, 'Agent').click()
  const panel = page.locator('[data-tool="ai"]')
  await panel.getByRole('heading', { name: title }).waitFor()
  await panel.getByText('Manual', { exact: true }).waitFor()
  assert.equal(await panel.locator('header').getByRole('button').count(), 2)
  assert.equal(await panel.getByTitle(/Saved ·/).count(), 0)
  assert.equal(await panel.getByRole('button', { name: 'Undo', exact: true }).count(), 1)
  assert.ok(await panel.getByText('Changed 1 file', { exact: true }).locator('../..').getByRole('button', { name: 'Undo' }).isVisible())
  await button(page, 'Model').click()
  await page.getByText('Web content requires Manual.').waitFor()
  const menu = page.locator('[data-slot=popover-content][data-state=open]')
  await menu.getByText('Manual', { exact: true }).waitFor()
  assert.equal(await menu.getByRole('radio').count(), 0)
  await page.keyboard.press('Escape')
  const rail = panel.getByRole('navigation', { name: 'Conversation turns' })
  await rail.getByRole('button', { name: 'Conversation turns' }).click()
  await page.locator('[data-slot="popover-content"]').getByText('Question 1', { exact: true }).click()
  const first = rail.locator('[aria-current=true]')
  assert.equal(await first.getAttribute('aria-label'), '1 · Question 1')
  await first.hover()
  const preview = page.locator('[data-slot=tooltip-content]').filter({ hasText: 'Turn 1' })
  await preview.waitFor()
  assert.ok((await first.boundingBox())!.height <= 16)
  const top = (await preview.boundingBox())!
  const mark = (await first.boundingBox())!
  assert.ok(Math.abs(top.y + top.height / 2 - mark.y - mark.height / 2) < 10)
  assert.ok(top.x > mark.x && top.x < mark.x + 40)
  await panel.getByRole('heading', { name: title }).waitFor()
  await first.click()
  assert.equal(await first.getAttribute('aria-label'), '1 · Question 1')
  assert.ok((await panel.locator('pre').first().boundingBox())!.x >= (await rail.boundingBox())!.x + 32)
  const start = panel.locator('[data-agent-turn=u0]')
  assert.ok(await start.evaluate(el => el.parentElement!.scrollTop < 20))
  assert.ok(await panel.locator('pre').first().evaluate(el => el.scrollWidth <= el.clientWidth))
  const transcript = start.locator('..')
  const scrollbar = () => transcript.evaluate(el => {
    const style = el.ownerDocument.defaultView!.getComputedStyle(el)
    return { width: style.scrollbarWidth, color: style.scrollbarColor }
  })
  const idle = await scrollbar()
  assert.equal(idle.width, 'thin')
  await transcript.hover()
  assert.notEqual((await scrollbar()).color, idle.color)
  await button(page, 'View').click()
  await page.getByRole('menuitemradio', { name: 'Agent only' }).click()
  await button(page, 'Back to editor').waitFor()
  assert.ok(await start.evaluate(el => {
    const scroll = el.parentElement!
    return scroll.scrollHeight > scroll.clientHeight
      && el.getBoundingClientRect().width <= 770 && el.getBoundingClientRect().left > 200
  }))
  assert.equal((await scrollbar()).width, 'none')
  await panel.locator('[data-conversation-stats]').getByText('Manual', { exact: true }).waitFor()
  // Radix still captures wheel events during the layout menu's exit animation.
  await page.locator('[data-slot="dropdown-menu-content"]').waitFor({ state: 'detached' })
  assert.ok(await transcript.evaluate(el => el.scrollTop < 20))
  await transcript.hover()
  await page.mouse.wheel(0, 480)
  await page.waitForFunction(el => el.scrollTop > 100, await transcript.elementHandle())
  await rail.getByRole('button', { name: '1 · Question 1', exact: true }).click()
  assert.ok(await transcript.evaluate(el => el.scrollTop < 20))
  await button(page, 'Model').click()
  await menu.getByText('Web content requires Manual.').waitFor()
  assert.equal(await menu.getByRole('radio').count(), 0)
  await page.keyboard.press('Escape')
  assert.ok(await start.evaluate(el => el.parentElement!.scrollTop < 20))
  await button(page, 'Back to editor').click()
  assert.ok(await start.evaluate(el => el.parentElement!.scrollTop < 20))
  await button(page, 'Chats').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByText(title).waitFor()
  await dialog.getByRole('searchbox').fill('METHODS')
  await dialog.getByText('Methods').waitFor()
  assert.equal(await dialog.getByText(title).count(), 0)
  assert.ok(await dialog.getByRole('button', { name: 'Rename' }).isVisible())
  assert.ok(await dialog.getByRole('button', { name: 'Delete' }).isVisible())
  await dialog.getByRole('button', { name: 'Rename' }).click()
  const rename = dialog.getByRole('textbox')
  await rename.fill('Temporary name')
  await rename.press('Escape')
  await dialog.getByText('Methods', { exact: true }).waitFor()
  assert.equal(await dialog.getByRole('searchbox').inputValue(), 'METHODS')
  assert.equal(writes, 0)
})

test('Agent tables keep two columns readable and scroll wide results locally', async t => {
  // Isolate the resized sidebar and Agent-only layout from the other editor tests.
  const page = await browser.newPage({
    storageState: { cookies: await context.cookies(), origins: [] }, viewport: { width: 1500, height: 950 }, locale: 'en-US',
  })
  page.setDefaultTimeout(10_000)
  page.on('pageerror', error => errors.push(error.message))
  t.after(() => page.close())
  const key = 'section_results_comparison_experimental_data_2026_appendix'
  const text = [
    '| 检查项 | 结果 |',
    '| --- | --- |',
    '| 编译 | 已通过，0 个错误。 |',
    '| 图表编号与交叉引用的一致性 | 缺少引用 `' + key + '`。请检查来源。 |',
    '| 参考文献 | 见 [参考链接](https://example.org/paper) 和 `main.tex:2`。 |',
    '',
    '| Check | Result |',
    '| --- | --- |',
    '| Bibliography and cross-reference consistency | Found two unmatched citations in the introduction. |',
    '| Build | See chapter two for details. |',
    '',
    '| Section | Figures | Tables | Notes | Labels | Status |',
    '| --- | --- | --- | --- | --- | --- |',
    '| Methods | 2 | 3 | One change | 4 | Complete |',
  ].join('\n')
  const items = [
    { kind: 'user', id: 'u', text: 'Check the paper', attachments: [] },
    { kind: 'assistant', id: 'a', text: 'Ready.' },
    { kind: 'user', id: 'u2', text: 'Show the results', attachments: [] },
    { kind: 'assistant', id: 'tables', text },
  ]
  await page.route('**/api/ai/status', r => r.fulfill({ json: {
    available: true, model: null, models: [], thinkingLevel: 'off', auto: { on: false }, web: false,
  } }))
  await page.route('**/ai/session/events', r => r.fulfill({
    contentType: 'text/event-stream',
    body: 'retry: 60000\ndata: ' + JSON.stringify({ type: 'snapshot', state: { id: 's', running: false, items, changes: { files: [] } } }) + '\n\n',
  }))
  await page.goto(url)
  await button(page, 'Agent').click()
  const reply = page.locator('[data-agent-reply=tables]')
  const tables = reply.getByRole('table')
  await tables.nth(2).waitFor()
  const panel = page.locator('[data-tool="ai"]')
  const fits = async () => {
    const available = (await reply.boundingBox())!.width
    for (const table of [tables.first(), tables.nth(1)]) {
      const columns = await table.getByRole('columnheader').evaluateAll(cells => cells.map(cell => cell.clientWidth))
      assert.equal(columns.length, 2)
      assert.ok(columns[0]! >= 70 && columns[0]! < columns[1]!)
      assert.ok((await table.boundingBox())!.width <= available + 1)
      assert.ok(await table.getByRole('cell').evaluateAll(cells => cells.every(c => c.scrollWidth <= c.clientWidth + 1)))
    }
    assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth))
  }
  await fits()
  await reply.getByText(key, { exact: true }).waitFor()
  await reply.getByRole('button', { name: 'main.tex:2' }).waitFor()
  assert.equal(await reply.getByRole('link', { name: '参考链接' }).getAttribute('href'), 'https://example.org/paper')
  const edge = (await panel.boundingBox())!
  await page.mouse.move(edge.x + edge.width, 300)
  await page.mouse.down()
  await page.mouse.move(edge.x + edge.width - 120, 300, { steps: 6 })
  await page.mouse.up()
  assert.ok((await panel.boundingBox())!.width < edge.width)
  await fits()
  const wide = tables.nth(2)
  const thumb = reply.locator('[data-orientation=horizontal] > div')
  await thumb.waitFor()
  await thumb.scrollIntoViewIfNeeded()
  const rect = (await thumb.boundingBox())!
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2)
  await page.mouse.down()
  await page.mouse.move(rect.x + rect.width / 2 + 500, rect.y + rect.height / 2, { steps: 6 })
  await page.mouse.up()
  const last = (await wide.getByText('Complete').boundingBox())!
  const bounds = (await reply.boundingBox())!
  assert.ok(last.x + last.width <= bounds.x + bounds.width + 1)

  const body = page.locator('body')
  await body.evaluate(el => Object.defineProperty(el.ownerDocument.defaultView!.navigator, 'clipboard', {
    value: { writeText: async (s: string) => { el.dataset.clip = s } },
  }))
  await reply.locator('..').getByRole('button', { name: 'Copy', exact: true }).click()
  assert.equal(await body.getAttribute('data-clip'), text)
  await button(page, 'View').click()
  await page.getByRole('menuitemradio', { name: 'Agent only', exact: true }).click()
  await button(page, 'Back to editor').waitFor()
  await thumb.waitFor({ state: 'hidden' })
  assert.ok((await wide.boundingBox())!.width <= (await reply.boundingBox())!.width + 1)
  await page.setViewportSize({ width: 390, height: 760 })
  await thumb.waitFor()
  await fits()
})

test('Agent only keeps the draft, copies individual blocks and retains review and layout controls', async t => {
  const page = await browser.newPage({
    storageState: await context.storageState(), viewport: { width: 1500, height: 950 }, locale: 'en-US', hasTouch: true,
  })
  page.setDefaultTimeout(10_000)
  page.on('pageerror', error => errors.push(error.message))
  t.after(() => page.close())
  const model = { provider: 'test', id: 'quick', name: 'Quick', contextWindow: 8000, reasoning: false, thinkingLevels: ['off'] }
  await page.route('**/api/ai/status', r => r.fulfill({ json: {
    available: true, model, models: [model], thinkingLevel: 'off', auto: { on: true, available: true, strong: model, light: model }, web: true,
  } }))
  await page.route('**/api/ai/permission', r => r.fulfill({ json: { permission: 'full' } }))
  const first = 'a < b && c\n  second line\n\n  last line\n'
  const second = '\\[ x^2 \\]\n'
  const text = 'First\n\n```latex\n' + first + '```\n\nNext\n\n~~~tex\n' + second + '~~~\n\n> Quoted text\n\n$$\ny^2\n$$'
  const items = [
    { kind: 'user', id: 'u', text: 'Show an example', attachments: [] },
    { kind: 'assistant', id: 'progress', text: 'Checking the source.' },
    { kind: 'tool', id: 'read1', name: 'read_file', label: 'Read main.tex', status: 'ok' },
    { kind: 'tool', id: 'read2', name: 'read_file', label: 'Read chapter.tex', status: 'ok' },
    { kind: 'assistant', id: 'a', text },
  ]
  const files = [{ path: 'chapter.tex', base: 'Old', proposed: 'New', kind: 'modified' }]
  await page.route('**/ai/session/events', r => r.fulfill({
    contentType: 'text/event-stream',
    body: 'data: ' + JSON.stringify({ type: 'snapshot', state: { id: 's', title: 'Examples', running: false, items, changes: { files },
      contextTokens: 1600, conversationTokens: 12345, lastRequestCache: { read: 600, input: 1000 }, lastRequestOutputRate: 44.2 } }) + '\n\n',
  }))
  await page.goto(url)
  const body = page.locator('body')
  await body.evaluate(el => Object.defineProperty(el.ownerDocument.defaultView!.navigator, 'clipboard', {
    value: { writeText: async (s: string) => { el.dataset.clip = s } },
  }))
  await button(page, 'Agent').click()
  const panel = page.locator('[data-tool="ai"]')
  const composer = panel.getByRole('textbox', { name: 'Agent' })
  await composer.fill('Still drafting')
  const choose = async (name: string) => {
    await button(page, 'View').click()
    await page.getByRole('menuitemradio', { name, exact: true }).click()
  }
  const checkProgress = async () => {
    const progress = panel.locator('[data-agent-reply=progress]')
    const steps = panel.getByRole('button', { name: /2 steps/ })
    await progress.hover()
    assert.equal(await panel.getByRole('button', { name: 'Copy', exact: true }).count(), 1)
    const gap = async () => {
      const reply = (await progress.boundingBox())!
      return (await steps.boundingBox())!.y - reply.y - reply.height
    }
    const hovered = await gap()
    assert.ok(hovered >= 8 && hovered <= 14)
    await steps.hover()
    assert.equal(await gap(), hovered)
    await steps.click()
    await panel.getByRole('button', { name: 'main.tex', exact: true }).waitFor()
    await steps.click()
  }
  await checkProgress()
  await choose('Agent only')
  const back = button(page, 'Back to editor')
  await back.waitFor()
  await checkProgress()
  assert.equal(await composer.inputValue(), 'Still drafting')
  assert.ok((await panel.boundingBox())!.width > 1200)
  assert.equal(await page.locator('#editor').isVisible(), false)
  assert.equal(await page.locator('#preview').isVisible(), false)
  const block = panel.getByRole('button', { name: 'Copy block' })
  await block.nth(3).waitFor()
  const header = panel.locator('header').first()
  await header.getByRole('heading', { name: 'Examples' }).waitFor()
  await header.getByRole('button', { name: 'New chat' }).waitFor()
  await header.getByRole('button', { name: 'Chats' }).waitFor()
  assert.equal(await button(page, 'View').count(), 0)
  const stats = panel.locator('[data-conversation-stats]')
  for (const label of ['12k tokens', '44.2 tok/s', 'Cache 60%', 'Full access']) {
    await stats.getByText(label, { exact: true }).waitFor()
  }
  assert.ok((await stats.boundingBox())!.height < 36)
  assert.doesNotMatch(await stats.innerText(), /turn|step/i)
  const meter = panel.getByLabel('Context', { exact: true })
  assert.equal(await meter.innerText(), '1.6k / 8k')
  await meter.hover()
  assert.equal(await meter.getAttribute('data-slot'), null)
  assert.equal(await meter.getAttribute('title'), null)
  assert.equal(await meter.getAttribute('aria-description'), 'Context: 1,600 of 8,000 tokens (20%)')
  const speed = (await stats.getByText('44.2 tok/s').boundingBox())!
  const usage = (await meter.boundingBox())!
  const permission = stats.getByText('Full access', { exact: true })
  await permission.locator('svg.lucide-shield-alert').waitFor()
  const left = (await permission.boundingBox())!
  assert.ok(left.x + left.width < speed.x)
  assert.ok(Math.abs(left.x + usage.x + usage.width - page.viewportSize()!.width) < 3)
  assert.ok(Math.abs(speed.y - usage.y) < 2)
  const picker = button(page, 'Model')
  assert.equal(await picker.innerText(), 'Auto')
  const input = composer.locator('..')
  assert.ok(await input.getByRole('button', { name: 'Model' }).isVisible())
  const trigger = (await picker.boundingBox())!
  const send = (await button(page, 'Send').boundingBox())!
  assert.ok(trigger.x < send.x && Math.abs(trigger.y - send.y) < 3)
  assert.ok((await stats.boundingBox())!.y >= trigger.y + trigger.height)
  assert.equal(await button(page, 'Permissions').count(), 0)
  await picker.click()
  await page.getByRole('radio', { name: 'Full access', checked: true }).waitFor()
  const web = page.getByRole('switch', { name: 'Web search' })
  await web.click()
  const locked = stats.getByText('Manual', { exact: true })
  await locked.locator('svg.lucide-shield-check').waitFor()
  const manual = (await locked.boundingBox())!
  assert.ok(manual.x + manual.width < (await stats.getByText('44.2 tok/s').boundingBox())!.x)
  await page.getByText('Web search requires Manual.').waitFor()
  assert.equal(await page.getByRole('radiogroup', { name: 'Permissions' }).count(), 0)
  await web.click()
  await stats.getByText('Full access', { exact: true }).waitFor()
  await page.getByRole('radio', { name: 'Full access', checked: true }).waitFor()
  await page.keyboard.press('Escape')
  for (const [i, expected] of [first, second, 'Quoted text', 'y^2'].entries()) {
    await block.nth(i).click()
    assert.equal(await body.getAttribute('data-clip'), expected)
  }
  await page.getByText('Copied', { exact: true }).first().waitFor()
  await panel.getByRole('button', { name: 'Copy', exact: true }).click()
  assert.equal(await body.getAttribute('data-clip'), text)
  await panel.getByRole('button', { name: 'Review', exact: true }).click()
  await button(page, 'Apply selected').waitFor()
  await back.click()
  await page.locator('#editor').waitFor()
  await button(page, 'Conversation').click()
  assert.equal(await composer.inputValue(), 'Still drafting')
  await choose('Agent only')
  await page.setViewportSize({ width: 390, height: 740 })
  await back.waitFor()
  assert.ok((await stats.boundingBox())!.y >= (await picker.boundingBox())!.y + 30)
  await button(page, 'Context').waitFor()
  const access = (await permission.boundingBox())!
  const compact = (await meter.boundingBox())!
  assert.ok(access.x < 30 && compact.x + compact.width > 360)
  assert.ok(Math.abs(access.y + access.height / 2 - compact.y - compact.height / 2) < 2)
  assert.equal(await meter.innerText(), '1.6k / 8k')
  assert.doesNotMatch(await stats.innerText(), /tokens|tok\/s|Cache/)
  assert.ok(await stats.evaluate(el => el.scrollWidth <= el.clientWidth))
  assert.ok(await body.evaluate(el => el.scrollWidth <= el.clientWidth))
  await page.getByText('Copied', { exact: true }).first().waitFor({ state: 'hidden' })
  await meter.hover()
  const hover = page.getByRole('tooltip').filter({ hasText: 'Conversation tokens' })
  await hover.waitFor()
  await page.mouse.move(30, 100)
  await hover.waitFor({ state: 'hidden' })
  await meter.tap()
  const details = page.getByRole('dialog', { name: 'Context' })
  await details.waitFor()
  for (const value of ['Context: 1,600 of 8,000 tokens (20%)', 'Conversation tokens', '12,345', 'Last model request',
    'Output speed (incl. wait)', '44.2 tok/s', '600 tokens', '60%']) {
    await details.getByText(value, { exact: true }).waitFor()
  }
  assert.ok(await details.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().left >= 0))
  await page.touchscreen.tap(30, 100)
  await details.waitFor({ state: 'hidden' })
  await meter.press('Enter')
  await details.waitFor()
  await page.keyboard.press('Escape')
  await details.waitFor({ state: 'hidden' })
  await page.setViewportSize({ width: 768, height: 740 })
  await stats.getByText('12k tokens').waitFor()
  assert.equal(await button(page, 'Context').count(), 0)
  await page.setViewportSize({ width: 390, height: 740 })
  await button(page, 'Context').waitFor()
  await back.click()
  await page.locator('#editor').waitFor()
  await page.setViewportSize({ width: 1500, height: 950 })
})

test('Zotero separates the disclosure from the form and clears a cancelled key', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  let writes = 0
  await page.route('**/api/me/zotero', r => {
    if (r.request().method() === 'PUT') writes++
    return r.fulfill({ json: { connected: !!writes } })
  })
  await page.goto(new URL(url).origin + '/#/settings/sync')
  const card = page.locator('[data-setting=zotero]')
  const expand = card.getByRole('button', { name: 'Connect', exact: true })
  await expand.click()
  const field = card.getByLabel('API key')
  await field.fill('example-key')
  await card.getByRole('button', { name: 'Collapse' }).click()
  await expand.click()
  assert.equal(await field.inputValue(), '')
  await field.fill('example-key')
  await card.getByRole('button', { name: 'Cancel' }).click()
  await expand.click()
  assert.equal(await field.inputValue(), '')
  assert.equal(writes, 0)
  await field.fill('example-key')
  await card.locator('form').getByRole('button', { name: 'Connect' }).click()
  await card.getByRole('button', { name: 'Disconnect' }).waitFor()
  assert.equal(writes, 1)
})

test('Agent web search is off by default, follows the chat and leaves the saved permission alone', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  await page.setViewportSize({ width: 1200, height: 720 })
  const models = Array.from({ length: 30 }, (_, i) => ({
    provider: 'test', id: 'm' + i, name: 'Model ' + (i + 1), contextWindow: 8000, reasoning: true, thinkingLevels: ['off', 'high'],
  }))
  await page.route('**/api/ai/status', r => r.fulfill({ json: {
    available: true, model: models[0], models, thinkingLevel: 'off', auto: { on: false, available: false }, web: true,
  } }))
  let writes = 0
  await page.route('**/api/ai/permission', r => {
    if (r.request().method() === 'PUT') writes++
    return r.fulfill({ json: { permission: 'full' } })
  })
  let id = 'first'
  const snapshot = () => ({ id, running: false, items: [{ kind: 'user', id: 'u', text: 'Hi', attachments: [] }], changes: { files: [] } })
  await page.route('**/ai/session/events', r => r.fulfill({
    contentType: 'text/event-stream',
    body: 'data: ' + JSON.stringify({ type: 'snapshot', state: snapshot() }) + '\n\n',
  }))
  await page.route('**/ai/session/reset', r => {
    id = 'second'
    return r.fulfill({ json: snapshot() })
  })
  const sent: (string | undefined)[] = []
  await page.route('**/ai/session/messages', r => {
    sent.push(r.request().postDataJSON().webSearchChatId)
    return r.fulfill({ status: 202, json: { ok: true } })
  })
  await page.goto(url)
  await button(page, 'Agent').click()
  const panel = page.locator('[data-tool="ai"]')
  const send = async () => {
    await panel.getByRole('textbox', { name: 'Agent' }).fill('Test')
    await button(page, 'Send').click()
    await page.getByRole('button', { name: 'Send', disabled: true }).waitFor()
  }
  const menu = page.locator('[data-slot=popover-content][data-state=open]')
  const toggle = menu.getByRole('switch', { name: 'Web search' })
  const full = panel.getByText('Full access', { exact: true })
  await full.waitFor()
  await send()
  await button(page, 'Model').click()
  assert.equal(await toggle.isChecked(), false)
  const list = menu.getByRole('listbox')
  assert.ok(await list.evaluate(el => el.clientHeight <= 160 && el.scrollHeight > el.clientHeight))
  await menu.getByRole('option').last().scrollIntoViewIfNeeded()
  assert.ok(await list.evaluate(el => el.scrollTop > 0))
  await toggle.click()
  await panel.getByText('Manual', { exact: true }).waitFor()
  assert.equal(await menu.getByRole('radiogroup', { name: 'Permissions' }).count(), 0)
  const hint = menu.getByText('Web search requires Manual.')
  assert.ok(await hint.evaluate(el => el.clientHeight < 2 * parseFloat(el.ownerDocument.defaultView!.getComputedStyle(el).lineHeight)))
  await page.keyboard.press('Escape')
  await button(page, 'Files').click()
  await button(page, 'Agent').click()
  await send()
  await button(page, 'Model').click()
  assert.ok(await toggle.isChecked())
  await toggle.click()
  await full.waitFor()
  await page.keyboard.press('Escape')
  await send()
  assert.deepEqual(sent, [undefined, 'first', undefined])
  await button(page, 'Model').click()
  await toggle.click()
  await page.keyboard.press('Escape')
  await button(page, 'New chat').click()
  await full.waitFor()
  await button(page, 'Model').click()
  assert.equal(await toggle.isChecked(), false)
  assert.equal(writes, 0)
})

test('Agent shows the edit hint, review actions and a single muted undone result', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const model = { provider: 'test', id: 'quick', name: 'Quick', contextWindow: 8000, reasoning: false, thinkingLevels: ['off'] }
  await page.route('**/api/ai/status', r => r.fulfill({ json: {
    available: true, model, models: [model], thinkingLevel: 'off', auto: { on: false, available: false }, web: true,
  } }))
  await page.route('**/api/ai/permission', r => r.fulfill({ json: { permission: 'full' } }))
  const title = 'Polish introduction'
  const items = [
    { kind: 'user', id: 'u1', text: 'Please polish the introduction in chapter.tex without changing the title.', attachments: [] },
    { kind: 'tool', id: 'edit', name: 'edit_file', label: 'Edit chapter.tex', status: 'error', result: 'old_text was not found in chapter.tex.' },
  ]
  const files = [{ path: 'chapter.tex', base: 'Old', proposed: 'New', kind: 'modified' }]
  const results = [
    { kind: 'changes', id: 'diff', files: [{ kind: 'modified', path: 'chapter.tex', added: 1, removed: 1 }] },
    { kind: 'notice', id: 'done', outcome: 'undone', level: 'info', text: "Undid the AI agent's changes." },
  ]
  let phase = 'editing'
  const message = 'Applied changes to chapter.tex. Build: 2 → 1 errors.'
  const applied = [...items, results[0], { kind: 'notice', id: 'ok', outcome: 'applied', level: 'success', text: message }]
  await page.route('**/ai/session/events', r => r.fulfill({
    contentType: 'text/event-stream',
    body: 'retry: 60000\ndata: ' + JSON.stringify({ type: 'snapshot', state: {
      id: 'one', title, running: phase === 'editing',
      items: phase === 'undone' ? [...items, ...results] : phase === 'applied' ? applied : phase === 'editing' ? items : [...items, results[0]],
      changes: phase === 'review' || phase === 'trial'
        ? { files, turn: { base: { 'chapter.tex': 'Previous draft' } }, trial: phase === 'trial' ? { errors: 0 } : undefined }
        : { files: [] },
    } }) + '\n\n',
  }))
  const panel = page.locator('[data-tool="ai"]')
  const visit = async () => {
    await page.goto(url)
    await button(page, 'Agent').click()
    await panel.getByRole('heading', { name: title }).waitFor()
  }
  await visit()
  await panel.getByPlaceholder('Try to avoid editing the same text while the Agent works.').waitFor()
  await panel.getByText('Could not find the text to edit.').waitFor()
  await button(page, 'Model').click()
  await page.getByRole('switch', { name: 'Web search', disabled: true }).waitFor()
  await panel.getByText('Full access', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  phase = 'review'
  await page.goto('about:blank')
  await visit()
  const draft = panel.getByText('1 file changed', { exact: true }).locator('..')
  const bounds = await draft.boundingBox()
  phase = 'trial'
  await page.goto('about:blank')
  await visit()
  assert.deepEqual(await draft.boundingBox(), bounds)
  assert.doesNotMatch(await draft.innerText(), /test build/i)
  const summary = panel.getByText('Changed 1 file in the draft', { exact: true })
  await summary.waitFor()
  assert.ok(await summary.evaluate(el => el.scrollWidth <= el.clientWidth && el.ownerDocument.defaultView!.getComputedStyle(el).whiteSpace === 'nowrap'))
  assert.equal(await panel.getByRole('button', { name: 'View diff' }).count(), 0)
  await panel.getByRole('button', { name: 'Review', exact: true }).click()
  await panel.getByText('Test build: passes').waitFor()
  await panel.getByRole('tab', { name: 'All changes', selected: true }).waitFor()
  await panel.getByRole('tab', { name: 'Latest changes' }).click()
  await panel.getByText('Previous draft', { exact: true }).waitFor()
  for (const name of ['Review changes', 'Discard all', 'Apply selected']) {
    assert.equal(await panel.getByRole('button', { name, exact: true }).count(), 0)
  }
  await panel.getByRole('tab', { name: 'All changes' }).click()
  await panel.getByText('1 of 1 change selected', { exact: true }).waitFor()
  await panel.getByText('Old', { exact: true }).waitFor()
  assert.equal(await panel.getByText('Previous draft', { exact: true }).count(), 0)
  const buttons = ['Discard all', 'Apply selected'].map(name => panel.getByRole('button', { name, exact: true }))
  const actions = () => Promise.all(buttons.map(b => b.boundingBox()))
  const oldBounds = await actions()
  const [discard, apply] = oldBounds
  assert.ok(discard && apply && discard.height >= 36 && apply.height >= 36)
  assert.ok(discard.y === apply.y && discard.x + discard.width < apply.x)
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route('**/ai/session/apply', async route => {
    await gate
    await route.fulfill({ json: { outcome: 'applied', message } })
  })
  try {
    await buttons[1].click()
    await panel.getByText('Applying and compiling…').waitFor()
    assert.deepEqual(await actions(), oldBounds)
    for (const action of buttons) assert.ok(await action.isDisabled())
  } finally {
    release()
  }
  await panel.getByText('Applying and compiling…').waitFor({ state: 'hidden' })
  phase = 'applied'
  await page.goto('about:blank')
  await visit()
  await panel.getByText(message, { exact: true }).waitFor()
  phase = 'undone'
  await page.goto('about:blank')
  await visit()
  const undone = panel.locator('[data-outcome=undone]')
  await undone.waitFor()
  assert.equal(await undone.innerText(), 'Undone')
  assert.equal(await panel.getByText(/Undid the AI|Applied changes/).count(), 0)
  assert.equal(await panel.getByRole('button', { name: 'Undo', exact: true }).count(), 0)
})

test('Search checks do not submit queries and group access has distinct all and selected modes', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  let checks = 0
  let queries = 0
  await page.route('**/api/admin/ai', async route => {
    const state = await (await route.fetch()).json()
    state.settings.web = { ...state.settings.web, services: ['tavily', 'exa'], search: 'tavily' }
    state.web.keys = ['tavily', 'exa']
    await route.fulfill({ json: state })
  })
  await page.route('**/api/admin/ai/web/*/check', r => {
    checks++
    return r.fulfill({ json: r.request().url().includes('/exa/') ? { status: 'unsupported' } : { status: 'reachable', ms: 25, via: 'key' } })
  })
  await page.route('**/api/admin/ai/web/test', r => {
    queries++
    return r.fulfill({ json: { ok: true, results: 1, ms: 30, message: 'Example' } })
  })
  await page.goto(new URL(url).origin + '/#/admin/ai')
  const web = page.locator('[data-setting=web-search]')
  await web.getByText('API key verified · 25 ms').waitFor()
  await web.getByText('Check unavailable').waitFor()
  assert.equal(await web.getByText('Search not tested').count(), 0)
  await web.getByRole('button', { name: 'Tavily actions' }).click()
  await page.getByRole('menuitem', { name: 'Change API key' }).waitFor()
  assert.equal(await page.getByRole('menuitem', { name: 'Test search' }).count(), 0)
  await page.keyboard.press('Escape')
  assert.equal(queries, 0)
  assert.equal(checks, 2)
  await web.getByRole('button', { name: 'Connect', exact: true }).click()
  const service = page.getByRole('dialog')
  await service.getByRole('option').filter({ hasText: 'Tavily' }).click()
  const key = service.getByLabel('Tavily API key')
  await key.fill('example-key')
  const all = service.getByRole('button', { name: 'All search services' })
  assert.ok((await all.boundingBox())!.y < (await key.boundingBox())!.y)
  await all.click()
  await service.getByRole('option').filter({ hasText: 'Exa' }).click()
  assert.equal(await service.getByLabel('Exa API key').inputValue(), '')
  await service.getByRole('button', { name: 'Cancel' }).click()
  assert.equal(queries, 0)

  await page.route('**/api/admin/ai/models', r => r.fulfill({ json: [
    { provider: 'deepseek', id: 'quick', name: 'Quick' }, { provider: 'openrouter', id: 'fast', name: 'Fast' },
  ] }))
  await page.goto(new URL(url).origin + '/#/admin/ai/usage')
  await button(page, 'New group').click()
  const group = page.getByRole('dialog')
  await group.getByText('Includes new providers and models automatically.').waitFor()
  await group.getByText('Selected', { exact: true }).click()
  await group.getByPlaceholder('Search models…').fill('Quick')
  await group.getByText('Quick', { exact: true }).click()
  await group.getByText('All models', { exact: true }).click()
  assert.equal(await group.getByPlaceholder('Search models…').count(), 0)
  await group.getByText('Selected', { exact: true }).click()
  assert.equal(await group.getByRole('checkbox', { name: /Quick/ }).getAttribute('aria-checked'), 'true')
  const period = group.getByRole('combobox', { name: 'Period' })
  for (const choice of ['Per day', 'Per month']) {
    const trigger = (await period.boundingBox())!
    await period.click()
    const list = page.getByRole('listbox')
    await list.waitFor()
    await list.evaluate(el => Promise.all(el.getAnimations().map((a: { finished: Promise<unknown> }) => a.finished)))
    assert.ok((await list.boundingBox())!.y >= trigger.y + trigger.height - 1)
    await page.getByRole('option', { name: choice }).click()
    assert.equal(await period.innerText(), choice)
  }
  await group.getByLabel('Group name').fill('Editors')
  await group.getByRole('button', { name: 'Save' }).click()
  await group.waitFor({ state: 'hidden' })
  await page.getByText('Editors', { exact: true }).first().waitFor()
})

test('Groups centers the first action, expands one group at a time and keeps Delete group on one line', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  await page.goto(new URL(url).origin + '/#/settings/groups')
  const groups = page.locator('[data-setting="groups"]')
  const create = groups.getByRole('button', { name: 'Create group', exact: true })
  const heading = groups.getByText('Share projects with a group')
  await heading.waitFor()
  const area = (await groups.boundingBox())!
  const action = (await create.boundingBox())!
  assert.ok(Math.abs(area.x + area.width / 2 - action.x - action.width / 2) < 2)
  const names = ['Research team', 'Lab meetings', 'Journal editors']
  const row = (name: string) => groups.locator('[data-slot="collapsible-trigger"]').filter({ hasText: name })
  for (const name of names) {
    await create.click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Name of the group').fill(name)
    assert.equal(await dialog.getByRole('textbox').count(), 1)
    await dialog.getByText(name.length + ' / 80').waitFor()
    await dialog.getByRole('button', { name: 'Create group' }).click()
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(await row(name).getAttribute('aria-expanded'), 'true')
  }
  await row(names[0]).click()
  assert.equal(await row(names[0]).getAttribute('aria-expanded'), 'true')
  assert.equal(await row(names[2]).getAttribute('aria-expanded'), 'false')
  for (const [index, name] of names.entries()) {
    if (index === 1) await page.setViewportSize({ width: 390, height: 740 })
    await button(page, 'Actions for ' + name).click()
    const remove = page.getByRole('menuitem', { name: 'Delete group', exact: true })
    await remove.waitFor()
    assert.ok(await remove.evaluate(el => el.clientHeight < 2 * parseFloat(el.ownerDocument.defaultView!.getComputedStyle(el).lineHeight)))
    await remove.click()
    await button(page, 'Delete').click()
    await row(name).waitFor({ state: 'detached' })
  }
  await heading.waitFor()
})

test('Agent picker follows the panel, keeps long names readable and reports cache statistics separately', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const light = { provider: 'test', id: 'light', name: 'Quick', contextWindow: 200000, reasoning: false, thinkingLevels: ['off'] }
  const strong = { ...light, id: 'strong', name: 'Research-Reasoning-Model-Long-Name-2026-12-23', reasoning: true, thinkingLevels: ['off', 'medium', 'high'] }
  const status = { available: true, model: strong, models: [light, strong], thinkingLevel: 'high', auto: { on: true, available: true, light, strong }, web: false }
  await page.route('**/api/ai/status', r => r.fulfill({ json: status }))
  await page.route('**/api/ai/allowance', r => r.fulfill({ json: {
    period: 'day', tokens: 100000, cost: null, usedTokens: 900, usedCost: 0, resetsAt: new Date().toISOString(), exceeded: false,
  } }))
  let permission = 'manual'
  await page.route('**/api/ai/permission', r => {
    if (r.request().method() === 'PUT') permission = r.request().postDataJSON().permission
    return r.fulfill({ json: { permission } })
  })
  await page.route('**/api/ai/preference', r => r.fulfill({ json: { ...status, auto: { ...status.auto, on: r.request().postDataJSON().auto } } }))
  let rate: number | null = 42.56
  let cache: { read: number; input: number } | null = { read: 600, input: 1000 }
  await page.route('**/ai/session/events', route => route.fulfill({
    contentType: 'text/event-stream',
    body: 'data: ' + JSON.stringify({ type: 'snapshot', state: {
      id: 'chat', running: false, contextTokens: 1500, lastRequestCache: cache, lastRequestOutputRate: rate, items: [], changes: { files: [] },
    } }) + '\n\n',
  }))
  await page.goto(url)
  await button(page, 'Agent').click()
  const panel = page.locator('[data-tool="ai"]')
  const model = button(page, 'Model')
  const meter = panel.getByLabel('Context', { exact: true })
  const menu = page.locator('[data-slot="popover-content"]')
  const tooltip = page.getByRole('tooltip')
  const checkLayout = async (width: number) => {
    const box = (await panel.boundingBox())!
    assert.ok(Math.abs(box.width - width) < 2)
    await menu.evaluate(el => Promise.all(el.getAnimations().map((a: { finished: Promise<unknown> }) => a.finished)))
    const popup = (await menu.boundingBox())!
    const trigger = (await model.boundingBox())!
    assert.equal(await model.locator('svg.lucide-chevron-up').count(), 1)
    assert.ok(popup.y + popup.height <= trigger.y + 1, JSON.stringify({ popup, trigger }))
    assert.ok(Math.abs(box.width - popup.width) < 2 && Math.abs(box.x - popup.x) < 2, JSON.stringify({ popup, box }))
    const option = menu.getByRole('option').filter({ hasText: strong.name })
    assert.ok(await option.evaluate(el => el.scrollWidth <= el.clientWidth && el.clientHeight >= 36))
    assert.equal(await menu.getByRole('radiogroup', { name: 'Permissions' }).getByRole('radio').count(), 3)
    for (const name of ['Manual', 'Auto', 'Full access']) {
      const radio = menu.getByRole('radio', { name, exact: true })
      assert.ok(await radio.evaluate(el => el.scrollWidth <= el.clientWidth && el.clientHeight >= 32))
    }
  }
  await panel.getByText('Manual', { exact: true }).locator('svg.lucide-shield-check').waitFor()
  assert.equal(await model.locator('svg.lucide-chevron-up').count(), 1)
  await model.click()
  await checkLayout(352)
  const auto = menu.getByRole('option', { name: 'Auto', exact: true })
  assert.equal(await auto.innerText(), 'Auto')
  assert.equal(await menu.getByRole('radiogroup', { name: 'Thinking' }).count(), 0)
  await auto.hover()
  await tooltip.filter({ hasText: 'depending on the question' }).waitFor()
  await menu.getByRole('option').filter({ hasText: strong.name }).click()
  await menu.getByRole('radiogroup', { name: 'Thinking' }).waitFor()
  await menu.getByLabel('AI usage').waitFor()
  await menu.getByRole('radio', { name: 'Full access' }).click()
  await model.click()
  await menu.waitFor({ state: 'hidden' })
  const full = panel.getByText('Full access', { exact: true })
  await full.waitFor()
  const pair = async () => {
    const a = (await full.boundingBox())!
    const b = (await meter.boundingBox())!
    assert.ok(Math.abs(a.y - b.y) < 3 && a.height < 22 && a.x + a.width + 8 <= b.x, JSON.stringify({ a, b }))
    assert.equal(await panel.getByText(/Permission:|Thinking|High/).count(), 0)
    assert.equal(await panel.getByLabel('AI usage').count(), 0)
    assert.equal(await meter.evaluate(el => el.parentElement!.children.length), 2)
  }
  await pair()
  await meter.hover()
  await tooltip.filter({ hasText: 'Last model request' }).waitFor()
  assert.match(await tooltip.innerText(), /Output speed \(incl\. wait\)\s*42\.6 tok\/s/)
  assert.match(await tooltip.innerText(), /Cache hits\s*600 tokens\s*Cache hit rate\s*60%/)
  const bounds = (await panel.boundingBox())!
  await page.mouse.move(bounds.x + bounds.width, 300)
  await page.mouse.down()
  await page.mouse.move(bounds.x + 210, 300, { steps: 6 })
  await page.mouse.up()
  await pair()
  await model.click()
  await checkLayout(232)
  await page.setViewportSize({ width: 1100, height: 760 })
  await page.reload()
  await button(page, 'Agent').click()
  await full.waitFor()
  await model.click()
  await checkLayout(312)
  await model.click()
  await menu.waitFor({ state: 'hidden' })
  await pair()
  cache = null
  rate = null
  await page.reload()
  await button(page, 'Agent').click()
  await meter.filter({ hasText: '1.5k' }).hover()
  await tooltip.filter({ hasText: 'Last model request' }).waitFor()
  assert.equal((await tooltip.innerText()).match(/Unavailable/g)?.length, 3)
})

test('Agent streaming continues while its panel is closed and keeps one live stream', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  await page.addInitScript(() => {
    let connections = 0
    globalThis.EventSource = class extends EventSource {
      constructor(url: string | URL, options?: EventSourceInit) {
        super(url, options)
        if (this.url.endsWith('/ai/session/events')) {
          connections++
          Object.assign(globalThis, { agentStream: this, agentConnections: connections })
        }
      }
    }
  })
  await page.route('**/api/ai/status', r => r.fulfill({ json: {
    available: true, model: null, models: [], thinkingLevel: 'off', auto: { on: false }, web: false,
  } }))
  const history = [
    { kind: 'user', id: 'u0', text: 'Old question', attachments: [] },
    { kind: 'assistant', id: 'a0', text: 'Old answer' },
  ]
  await page.route('**/ai/session/events', r => r.fulfill({
    contentType: 'text/event-stream',
    body: 'retry: 60000\ndata: ' + JSON.stringify({ type: 'snapshot', state: { id: 's', running: false, items: history, changes: { files: [] } } }) + '\n\n',
  }))
  const emit = (event: object) => page.evaluate(data => {
    const { agentStream } = globalThis as typeof globalThis & { agentStream: EventSource }
    agentStream.dispatchEvent(new MessageEvent('message', { data }))
  }, JSON.stringify(event))
  await page.goto(url)
  await button(page, 'Agent').click()
  const panel = page.locator('[data-tool=ai]')
  await panel.locator('[data-agent-reply=a0]').waitFor()
  await emit({ type: 'running', running: true })
  await emit({ type: 'item', item: { kind: 'user', id: 'u1', text: 'New question', attachments: [] } })
  await emit({ type: 'item', item: { kind: 'assistant', id: 'a1', text: '' } })
  await emit({ type: 'delta', id: 'a1', text: 'Hel' })
  await panel.getByText('Hel', { exact: true }).waitFor()
  // Switching to another tool unmounts the panel while the stream stays connected.
  await button(page, 'Files').click()
  await page.locator('[data-tool=files]').waitFor()
  await emit({ type: 'delta', id: 'a1', text: 'lo' })
  await page.waitForTimeout(150)
  await button(page, 'Agent').click()
  await panel.getByText('Hello', { exact: true }).waitFor()
  await emit({ type: 'delta', id: 'a1', text: '!' })
  await panel.getByText('Hello!', { exact: true }).waitFor()
  await emit({ type: 'running', running: false })
  assert.equal(await page.evaluate(() => (globalThis as typeof globalThis & { agentConnections: number }).agentConnections), 1)
  assert.equal(await panel.locator('[data-agent-reply=a0]').count(), 1)
})

test('Auto labels stay on completed replies and wait for the next turn to finish', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  await page.route('**/api/ai/status', r => r.fulfill({ json: {
    available: true, model: null, models: [], thinkingLevel: 'off', auto: { on: true }, web: false,
  } }))
  // Drive the production EventSource handler one update at a time without a model.
  await page.addInitScript(() => {
    globalThis.EventSource = class extends EventSource {
      constructor(url: string | URL, options?: EventSourceInit) {
        super(url, options)
        if (this.url.endsWith('/ai/session/events')) Object.assign(globalThis, { agentStream: this })
      }
    }
  })
  const emit = (event: object) => page.evaluate(data => {
    const { agentStream } = globalThis as typeof globalThis & { agentStream: EventSource }
    agentStream.dispatchEvent(new MessageEvent('message', { data }))
  }, JSON.stringify(event))
  const items = [
    { kind: 'user', id: 'u', text: 'First question', attachments: [] },
    { kind: 'notice', id: 'n', level: 'info', text: 'Auto: Quick for a quick answer' },
    { kind: 'assistant', id: 'a', text: 'First answer' },
  ]
  await page.route('**/ai/session/events', r => r.fulfill({
    contentType: 'text/event-stream',
    body: 'retry: 60000\ndata: ' + JSON.stringify({ type: 'snapshot', state: { id: 's', running: false, items, changes: { files: [] } } }) + '\n\n',
  }))
  await page.goto(url)
  await button(page, 'Agent').click()
  const panel = page.locator('[data-tool="ai"]')
  const previous = panel.getByText('Auto · Quick', { exact: true })
  const current = panel.getByText('Auto · Strong', { exact: true })
  await previous.waitFor()
  await emit({ type: 'running', running: true })
  await panel.getByText('Working…').waitFor()
  assert.ok(await previous.isVisible())
  await emit({ type: 'item', item: { kind: 'user', id: 'u2', text: 'Second question', attachments: [] } })
  await emit({ type: 'item', item: { kind: 'notice', id: 'n2', level: 'info', text: 'Auto: Strong for this task' } })
  await emit({ type: 'phase', phase: 'replying' })
  await emit({ type: 'item', item: { kind: 'assistant', id: 'a2', text: '' } })
  await emit({ type: 'delta', id: 'a2', text: 'Partial' })
  await panel.getByText('Partial', { exact: true }).waitFor()
  const copies = panel.getByRole('button', { name: 'Copy', exact: true })
  assert.equal(await copies.count(), 1)
  assert.ok(await previous.isVisible())
  assert.equal(await current.count(), 0)
  await emit({ type: 'delta', id: 'a2', text: ' answer' })
  await panel.getByText('Partial answer', { exact: true }).waitFor()
  assert.equal(await current.count(), 0)
  await emit({ type: 'item', item: { kind: 'tool', id: 'r', name: 'read_file', label: 'Read main.tex', status: 'ok' } })
  await emit({ type: 'item', item: { kind: 'assistant', id: 'final', text: 'Final answer' } })
  await panel.getByText('Final answer', { exact: true }).waitFor()
  assert.equal(await copies.count(), 1)
  await emit({ type: 'running', running: false })
  await current.waitFor()
  assert.equal(await copies.count(), 2)
  assert.equal(await panel.locator('[data-agent-reply=a2]').locator('..').getByRole('button', { name: 'Copy' }).count(), 0)
  assert.equal(await current.count(), 1)
  assert.ok(await previous.isVisible())
})


test('Agent copy actions appear when manual and Auto streamed replies end', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  await page.route('**/api/ai/status', r => r.fulfill({ json: {
    available: true, model: null, models: [], thinkingLevel: 'off', auto: { on: true }, web: false,
  } }))
  await page.route('**/api/ai/allowance', r => r.fulfill({ json: null }))
  await page.route('**/api/ai/permission', r => r.fulfill({ json: { permission: 'manual' } }))
  await page.addInitScript(() => {
    globalThis.EventSource = class extends EventSource {
      constructor(url: string | URL, options?: EventSourceInit) {
        super(url, options)
        if (String(url).endsWith('/ai/session/events')) Object.assign(globalThis, { agentCopyStream: this })
      }
    }
  })
  const emit = (event: object) => page.evaluate(data => {
    const stream = (globalThis as typeof globalThis & { agentCopyStream: EventSource }).agentCopyStream
    stream.dispatchEvent(new MessageEvent('message', { data }))
  }, JSON.stringify(event))
  const manual = 'Manual reply:\n\n```latex\nx = 1\n```\n'
  const auto = 'Auto reply:\n\n```latex\ny = 2\n```\n'
  const initial = {
    id: 's', running: true, changes: { files: [] },
    items: [
      { kind: 'user', id: 'u1', text: 'Manual question', attachments: [] },
      { kind: 'assistant', id: 'a1', text: '' },
    ],
  }
  await page.route('**/ai/session/events', r => r.fulfill({
    contentType: 'text/event-stream',
    body: 'retry: 60000\ndata: ' + JSON.stringify({ type: 'snapshot', state: initial }) + '\n\n',
  }))
  await page.goto(url)
  await button(page, 'Agent').click()
  const panel = page.locator('[data-tool="ai"]')
  await panel.getByText('Manual question', { exact: true }).waitFor()
  await emit({ type: 'delta', id: 'a1', text: manual })
  const first = panel.locator('[data-agent-reply=a1]')
  await first.getByText('Manual reply:', { exact: false }).waitFor()
  // Manual model, stream end without a model label: the footer appears on the same item object.
  await emit({ type: 'running', running: false })
  await first.locator('..').getByRole('button', { name: 'Copy', exact: true }).waitFor()
  await first.getByRole('button', { name: 'Copy block' }).waitFor()

  // Auto model, ending with a final snapshot carrying the full item list.
  await emit({ type: 'running', running: true })
  await emit({ type: 'item', item: { kind: 'user', id: 'u2', text: 'Auto question', attachments: [] } })
  await emit({ type: 'item', item: { kind: 'notice', id: 'n2', level: 'info', text: 'Auto: Quick for a quick answer' } })
  await emit({ type: 'item', item: { kind: 'assistant', id: 'a2', text: '' } })
  await emit({ type: 'delta', id: 'a2', text: auto })
  const second = panel.locator('[data-agent-reply=a2]')
  await second.getByText('Auto reply:', { exact: false }).waitFor()
  await emit({ type: 'snapshot', state: {
    id: 's', running: false, changes: { files: [] },
    items: [
      { kind: 'user', id: 'u1', text: 'Manual question', attachments: [] },
      { kind: 'assistant', id: 'a1', text: manual },
      { kind: 'user', id: 'u2', text: 'Auto question', attachments: [] },
      { kind: 'notice', id: 'n2', level: 'info', text: 'Auto: Quick for a quick answer' },
      { kind: 'assistant', id: 'a2', text: auto },
    ],
  } })
  await panel.getByText('Auto · Quick', { exact: true }).waitFor()
  await second.locator('..').getByRole('button', { name: 'Copy', exact: true }).waitFor()
  await second.getByRole('button', { name: 'Copy block' }).waitFor()
})

test('Skill chat copy actions appear when manual and Auto streamed replies end', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  await page.route('**/api/ai/status', r => r.fulfill({ json: {
    available: true, model: null, models: [], thinkingLevel: 'off', auto: { on: true }, web: false,
  } }))
  await page.route('**/api/me/ai/skills', r => r.fulfill({ json: [] }))
  await page.route('**/api/ai/allowance', r => r.fulfill({ json: null }))
  await page.addInitScript(() => {
    globalThis.EventSource = class extends EventSource {
      constructor(url: string | URL, options?: EventSourceInit) {
        super(url, options)
        if (String(url).endsWith('/skill-chat/events')) Object.assign(globalThis, { skillCopyStream: this })
      }
    }
  })
  const emit = (event: object) => page.evaluate(data => {
    const stream = (globalThis as typeof globalThis & { skillCopyStream: EventSource }).skillCopyStream
    stream.dispatchEvent(new MessageEvent('message', { data }))
  }, JSON.stringify(event))
  const manual = 'Skill manual reply:\n\n```markdown\nname: manual\n```\n'
  const auto = 'Skill auto reply:\n\n```markdown\nname: auto\n```\n'
  const initial = {
    id: 's1', running: true, changes: { files: [] },
    items: [
      { kind: 'user', id: 'u1', text: 'Write a manual skill', attachments: [] },
      { kind: 'assistant', id: 'a1', text: '' },
    ],
  }
  await page.route('**/api/me/ai/skill-chat/events', r => r.fulfill({
    contentType: 'text/event-stream',
    body: 'retry: 60000\ndata: ' + JSON.stringify({ type: 'snapshot', state: initial }) + '\n\n',
  }))
  await page.goto(new URL(url).origin + '/#/settings/skills')
  await page.getByText('Write a manual skill', { exact: true }).last().waitFor()
  await emit({ type: 'delta', id: 'a1', text: manual })
  const first = page.locator('[data-agent-reply=a1]')
  await first.getByText('Skill manual reply:', { exact: false }).waitFor()
  // Manual model ending with a final snapshot: the item object changes while
  // the footer appears without a model name, so AssistantReply must re-render.
  await emit({ type: 'snapshot', state: {
    id: 's1', running: false, changes: { files: [] },
    items: [
      { kind: 'user', id: 'u1', text: 'Write a manual skill', attachments: [] },
      { kind: 'assistant', id: 'a1', text: manual },
    ],
  } })
  await first.locator('..').getByRole('button', { name: 'Copy', exact: true }).waitFor()
  await first.getByRole('button', { name: 'Copy block' }).waitFor()

  // Auto model ending with running:false on the same item object.
  await emit({ type: 'running', running: true })
  await emit({ type: 'item', item: { kind: 'user', id: 'u2', text: 'Write an auto skill', attachments: [] } })
  await emit({ type: 'item', item: { kind: 'notice', id: 'n2', level: 'info', text: 'Auto: Quick for this task' } })
  await emit({ type: 'item', item: { kind: 'assistant', id: 'a2', text: '' } })
  await emit({ type: 'delta', id: 'a2', text: auto })
  const second = page.locator('[data-agent-reply=a2]')
  await second.getByText('Skill auto reply:', { exact: false }).waitFor()
  await emit({ type: 'running', running: false })
  await page.getByText('Auto · Quick', { exact: true }).waitFor()
  await second.locator('..').getByRole('button', { name: 'Copy', exact: true }).waitFor()
  await second.getByRole('button', { name: 'Copy block' }).waitFor()
})

test('Agent collects exact excerpts, removes individual quotes and follows up below the answer', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const items = [
    { kind: 'user', id: 'u', text: 'Please explain', attachments: [] },
    { kind: 'notice', id: 'n', level: 'info', text: 'Auto: Test model for a quick answer' },
    { kind: 'assistant', id: 'a', text: 'First sentence. Follow this fragment only. Last sentence.' },
  ]
  await page.route('**/api/ai/status', route => route.fulfill({ json: {
    available: true, model: null, models: [], thinkingLevel: 'off', auto: { on: false }, web: false,
  } }))
  await page.route('**/ai/session/events', route => route.fulfill({
    contentType: 'text/event-stream',
    body: 'data: ' + JSON.stringify({ type: 'snapshot', state: { id: 's', running: false, items, changes: { files: [] } } }) + '\n\n',
  }))
  const sent: { quotes?: unknown[]; selection?: unknown }[] = []
  await page.route('**/ai/session/messages', route => {
    if (route.request().postDataJSON().text === 'Retry me') return route.fulfill({ status: 409, json: { error: 'Try later' } })
    sent.push(route.request().postDataJSON())
    return route.fulfill({ status: 202, json: { ok: true } })
  })
  await page.goto(url)
  await button(page, 'Agent').waitFor()
  await button(page, 'Find in PDF').waitFor()
  const panel = page.locator('[data-tool="ai"]')
  const source = page.locator('.cm-content[contenteditable=true]').first()
  // Drag just a part of a line, leaving other words on both sides.
  const quote = async (term: string) => {
    const line = source.locator('.cm-line').filter({ hasText: term }).first()
    await line.hover()
    const pos = await line.evaluate((el, term) => {
      const walker = el.ownerDocument.createTreeWalker(el, 4)
      while (walker.nextNode()) {
        const node = walker.currentNode
        const start = node.textContent!.indexOf(term)
        if (start < 0) continue
        const range = el.ownerDocument.createRange()
        range.setStart(node, start)
        range.setEnd(node, start + term.length)
        const rect = range.getBoundingClientRect()
        return { x: rect.left + 1, y: rect.top + rect.height / 2, end: rect.right - 1 }
      }
      throw Error('Missing text')
    }, term)
    await page.mouse.move(pos.x, pos.y)
    await page.mouse.down()
    // Cross the outline update interval while dragging into a new section.
    if (term === 'ColTex') await page.waitForTimeout(150)
    await page.mouse.move(pos.end, pos.y, { steps: 6 })
    await page.mouse.up()
    const bar = page.locator('.cm-selection-actions')
    await bar.getByRole('button', { name: 'Add comment' }).waitFor()
    const bounds = (await bar.boundingBox())!
    const row = (await line.boundingBox())!
    assert.ok(bounds.y + bounds.height <= row.y - 5 || bounds.y >= row.y + row.height + 5)
    await bar.getByRole('button', { name: 'Ask Agent' }).click()
    await panel.getByText(term, { exact: true }).first().waitFor()
    await bar.waitFor({ state: 'hidden' })
  }
  await button(page, 'Agent').click()
  const composer = panel.getByRole('textbox', { name: 'Agent' })
  await panel.getByText('Auto · Test model').waitFor()
  await source.getByText('ColTex!', { exact: false }).first().dblclick()
  await page.locator('.cm-selection-actions').waitFor()
  assert.equal(await panel.getByRole('button', { name: /quote/ }).count(), 0)
  await composer.fill('No implicit attachment')
  await button(page, 'Send').click()
  await page.getByRole('button', { name: 'Send', disabled: true }).waitFor()
  assert.equal(sent.length, 1)
  assert.ok(!sent[0]!.quotes && !sent[0]!.selection)
  sent.length = 0
  // Collapse the double-click selection before dragging over those same
  // characters, or Chromium may drag the selected text instead.
  await source.focus()
  await page.keyboard.press('ArrowRight')
  await page.locator('.cm-selection-actions').waitFor({ state: 'hidden' })
  await quote('ColTex')
  const reply = panel.locator('[data-agent-reply="a"]')
  const model = panel.getByText('Auto · Test model', { exact: true })
  await model.waitFor()
  assert.ok((await model.boundingBox())!.y >= (await reply.boundingBox())!.y + (await reply.boundingBox())!.height)
  await button(page, 'Files').click()
  await page.getByRole('treeitem').filter({ hasText: 'chapter.tex' }).click()
  await active(page, 'chapter.tex').waitFor()
  await quote('First')
  await quote('Second')
  const remove = button(page, 'Remove quote')
  const tray = (n: number) => button(page, n + ' quotes')
  assert.equal(await tray(3).getAttribute('aria-expanded'), 'false')
  assert.ok((await tray(3).boundingBox())!.height <= 34)
  await tray(3).click()
  assert.equal(await remove.count(), 3)
  await remove.nth(1).click()
  assert.equal(await remove.count(), 2)
  await tray(2).click()
  const follow = async (excerpt: string) => {
    await reply.evaluate((el, text) => {
      const node = el.querySelector('p')!.firstChild!
      const range = el.ownerDocument.createRange()
      const start = node.textContent!.indexOf(text)
      range.setStart(node, start)
      range.setEnd(node, start + text.length)
      el.ownerDocument.getSelection()!.removeAllRanges()
      el.ownerDocument.getSelection()!.addRange(range)
    }, excerpt)
    await button(page, 'Follow up').click()
  }
  await follow('Follow this fragment only.')
  await follow('Last sentence.')
  await tray(4).click()
  assert.equal(await panel.getByText('Agent reply', { exact: true }).count(), 2)
  assert.equal(await remove.count(), 4)
  await composer.fill('Retry me')
  await button(page, 'Send').click()
  await panel.getByText('Try later', { exact: false }).waitFor()
  assert.equal(await composer.inputValue(), 'Retry me')
  assert.equal(await remove.count(), 4)
  await composer.fill('Compare')
  await button(page, 'Send').click()
  await remove.first().waitFor({ state: 'detached' })
  assert.deepEqual(sent[0]!.quotes, [
    { path: 'main.tex', text: 'ColTex', fromLine: 11, toLine: 11 },
    { path: 'chapter.tex', text: 'Second', fromLine: 2, toLine: 2 },
    { replyId: 'a', text: 'Follow this fragment only.' },
    { replyId: 'a', text: 'Last sentence.' },
  ])
  await quote('Third')
  await remove.click()
  await composer.fill('Without quotes')
  await button(page, 'Send').click()
  await page.getByRole('button', { name: 'Send', disabled: true }).waitFor()
  assert.equal(sent.length, 2)
  assert.ok(!sent[1]!.quotes && !sent[1]!.selection)
  await source.getByText('First line', { exact: true }).dblclick()
  await page.locator('.cm-selection-actions').getByRole('button', { name: 'Add comment' }).click()
  await page.getByPlaceholder('Add a comment…').waitFor()
})

test('provider cards show read-only latency and separate unsupported and denied checks', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const results = new Map([
    ['openrouter', { status: 'reachable', ms: 123, via: 'key' }],
    ['openai-codex', { status: 'unsupported' }],
    ['deepseek', { status: 'denied' }],
    ['google', { status: 'timeout' }],
  ])
  const calls: string[] = []
  await page.route('**/api/admin/ai', async route => {
    const response = await route.fetch()
    const state = await response.json()
    for (const p of state.providers) if (results.has(p.id)) {
      p.configured = { type: p.oauth ? 'oauth' : 'api_key', source: p.oauth ? 'OAuth' : 'stored credential' }
      p.stored = true
    }
    await route.fulfill({ response, json: state })
  })
  await page.route('**/api/admin/ai/providers/*/check', route => {
    const id = new URL(route.request().url()).pathname.split('/').at(-2)!
    calls.push(id)
    return route.fulfill({ json: results.get(id) })
  })
  await page.goto(new URL(url).origin + '/#/admin/ai')
  const card = page.locator('[data-setting="providers"]')
  const latency = card.getByText('123 ms', { exact: true })
  await latency.waitFor()
  await card.getByText('Check unavailable').waitFor()
  await card.getByText('Access denied').waitFor()
  await card.getByText('Request timed out').waitFor()
  await latency.hover()
  await page.getByRole('tooltip').filter({ hasText: 'API key verified' }).waitFor()
  await button(page, 'OpenRouter actions').click()
  await page.getByRole('menuitem', { name: 'Sign in again' }).waitFor()
  assert.equal(await page.getByRole('menuitem', { name: 'Test' }).count(), 0)
  assert.deepEqual(calls.sort(), [...results.keys()].sort())
  await page.route('**/api/admin/ai/providers/openrouter/login', route => route.fulfill({ json: {
    id: 'test', providerId: 'openrouter', status: 'done', type: 'oauth', events: [], prompt: null,
  } }))
  results.set('openrouter', { status: 'reachable', ms: 87, via: 'key' })
  await page.getByRole('menuitem', { name: 'Sign in again' }).click()
  await card.getByText('87 ms', { exact: true }).waitFor()
  assert.equal(calls.length, results.size + 1)
  assert.equal(calls.at(-1), 'openrouter')
})

test('provider logos follow all six themes without reopening the provider picker', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  await page.goto(new URL(url).origin + '/#/admin/ai')
  await page.locator('[data-setting="providers"]').getByRole('button', { name: 'Connect', exact: true }).click()
  const dialog = page.getByRole('dialog')
  for (const name of ['OpenRouter', 'Kimi', 'Qwen']) {
    await dialog.locator('svg title').filter({ hasText: name }).first().waitFor({ state: 'attached' })
  }
  for (const theme of ['light', 'dark', 'forest', 'moss', 'lavender', 'plum']) {
    const dark = ['dark', 'moss', 'plum'].includes(theme)
    const colors = await dialog.evaluate((panel, { theme, dark }) => {
      const document = panel.ownerDocument
      const view = document.defaultView!
      const root = document.documentElement
      root.classList.toggle('dark', dark)
      root.dataset.theme = theme
      root.style.colorScheme = dark ? 'dark' : 'light'
      const inks = (name: string) => {
        const svg = [...panel.querySelectorAll('svg')].find(el => el.querySelector('title')?.textContent === name)!
        // A surrounding action may have its own contrasting text color.
        svg.parentElement!.parentElement!.style.color = dark ? 'black' : 'white'
        return [...svg.querySelectorAll('path')].map(path => view.getComputedStyle(path).fill)
      }
      const sample = document.createElement('span')
      sample.style.color = 'var(--foreground)'
      panel.append(sample)
      const foreground = view.getComputedStyle(sample).color
      sample.remove()
      return { foreground, kimi: inks('Kimi'), router: inks('OpenRouter'), qwen: inks('Qwen') }
    }, { theme, dark })
    assert.equal(colors.kimi.at(-1), colors.foreground, theme)
    assert.notEqual(colors.kimi[0], colors.foreground, theme)
    assert.equal(colors.router[0], dark ? 'rgb(200, 255, 0)' : 'rgb(0, 0, 0)', theme)
    assert.equal(colors.qwen[0] === colors.foreground, dark, theme)
  }
})

test('gateway groups retain their provider while models show the vendor in Admin and Agent', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const models = [
    { id: 'anthropic/claude-sonnet', name: 'Sonnet', logo: 'Claude' },
    { id: 'google/gemini-flash', name: 'Flash', logo: 'Gemini' },
    { id: 'openai/gpt-4.1', name: 'GPT-4.1', logo: 'OpenAI' },
  ].map(model => ({ ...model, provider: 'openrouter', contextWindow: 8192, reasoning: false, thinkingLevels: ['off'] }))
  models.push({ ...models[0]!, id: 'deepseek-flash', name: 'DeepSeek Flash', provider: 'deepseek', logo: 'DeepSeek' },
    { ...models[0]!, id: 'thinkingmachines/inkling', name: 'Inkling', logo: 'OpenRouter' })
  models.push({ ...models[0]!, id: 'tencent/hy3', name: 'Tencent HY3', logo: 'Hunyuan' },
    { ...models[0]!, id: 'test-engine-next-cloud-event', name: 'Test Engine Next Cloud Event', logo: 'OpenRouter' })
  const checkMenu = async () => {
    const menu = page.locator('[data-slot="popover-content"]')
    await menu.locator('[cmdk-group-heading] svg title').filter({ hasText: 'OpenRouter' }).waitFor({ state: 'attached' })
    for (const model of models) {
      const option = menu.getByRole('option').filter({ hasText: model.name })
      await option.locator('svg title').filter({ hasText: model.logo }).waitFor({ state: 'attached' })
    }
    await menu.getByPlaceholder('Search models…').fill('tEnCeNt')
    await menu.getByRole('option').filter({ hasText: 'Sonnet' }).waitFor({ state: 'hidden' })
    assert.deepEqual(await menu.getByRole('option').allTextContents().then(rows => rows.map(r => r.replace(/Hunyuan/g, '').trim())), ['Tencent HY3'])
    await page.keyboard.press('Escape')
  }
  await page.route('**/api/admin/ai/models', route => route.fulfill({ json: models }))
  await page.goto(new URL(url).origin + '/#/admin/ai')
  await page.getByRole('combobox', { name: 'Judge model', exact: true }).click()
  await checkMenu()
  await page.route('**/api/ai/status', route => route.fulfill({ json: {
    available: true, model: models[0], models, thinkingLevel: 'off', auto: { on: false, available: false }, web: false,
  } }))
  await page.goto(url)
  await button(page, 'Agent').click()
  const picker = button(page, 'Model')
  await picker.locator('svg title').filter({ hasText: 'Claude' }).waitFor({ state: 'attached' })
  await picker.click()
  await checkMenu()
})

test('model lists keep search visible, follow collisions and open Strong below even after resize', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const models = Array.from({ length: 120 }, (_, i) => ({
    id: 'test-' + i, name: 'Model ' + i, provider: 'test', contextWindow: 8192, reasoning: true, thinkingLevels: ['off', 'high'],
  }))
  await page.route('**/api/admin/ai/models', route => route.fulfill({ json: models }))
  await page.setViewportSize({ width: 930, height: 450 })
  await page.goto(new URL(url).origin + '/#/admin/ai')
  const menu = page.locator('[data-slot=popover-content][data-state=open]')
  const search = menu.getByPlaceholder('Search models…')
  for (const role of ['Judge', 'Light', 'Strong']) {
    const trigger = page.getByRole('combobox', { name: role + ' model', exact: true })
    await trigger.evaluate(el => el.scrollIntoView({ block: 'end' }))
    await trigger.click()
    await search.waitFor()
    await menu.evaluate(el => Promise.all(el.getAnimations().map((a: { finished: Promise<unknown> }) => a.finished)))
    const above = role !== 'Strong'
    assert.equal(await menu.getAttribute('data-side'), above ? 'top' : 'bottom')
    const rotation = await trigger.locator('svg.lucide-chevron-down').evaluate(el => el.ownerDocument.defaultView.getComputedStyle(el).rotate)
    assert.equal(rotation, above ? '180deg' : 'none')
    for (const height of role === 'Strong' ? [450, 780, 360] : [450]) {
      await page.setViewportSize({ width: 930, height })
      await page.waitForFunction(button => {
        const popup = button.ownerDocument.getElementById(button.getAttribute('aria-controls'))
        const { innerHeight, innerWidth } = button.ownerDocument.defaultView
        const rect = popup.getBoundingClientRect()
        const anchor = button.getBoundingClientRect()
        return rect.top >= 0 && rect.bottom <= innerHeight && rect.left >= 0 && rect.right <= innerWidth &&
          (popup.getAttribute('data-side') === 'top' ? rect.bottom <= anchor.top : rect.top >= anchor.bottom)
      }, await trigger.elementHandle())
      if (!above) assert.equal(await menu.getAttribute('data-side'), 'bottom')
    }
    const before = await search.boundingBox()
    const list = menu.locator('[data-slot=command-list]')
    assert.ok(await list.evaluate(el => {
      el.scrollTop = el.scrollHeight
      return el.clientHeight > 60 && el.scrollTop > 0
    }))
    assert.deepEqual(await search.boundingBox(), before)
    await search.fill('Model 119')
    await menu.getByRole('option').filter({ hasText: 'Model 119' }).waitFor()
    await page.keyboard.press('Escape')
    await menu.waitFor({ state: 'hidden' })
  }
})

test('local endpoint presets, validated custom thinking and edit round trip', async t => {
  const page = await context.newPage()
  const saved = host.ai.getSettings()
  t.after(async () => {
    await page.close()
    await host.ai.updateSettings({ customProviders: saved.customProviders })
  })
  await page.route('**/api/admin/ai/providers/*/check', route => route.fulfill({ json: { status: 'unsupported' } }))
  await page.goto(new URL(url).origin + '/#/admin/ai')
  const card = page.locator('[data-setting="endpoints"]')
  await card.getByRole('button', { name: 'Add', exact: true }).click()
  const dialog = page.getByRole('dialog')
  const add = button(page, 'Add endpoint')
  await dialog.getByText('Required', { exact: false }).waitFor()
  await dialog.getByText('Optional').waitFor()
  assert.ok(await add.isDisabled())
  const pick = async (id: string, label: string) => {
    await dialog.locator(id).click()
    await page.getByRole('option', { name: label, exact: true }).click()
  }
  await dialog.locator('#ep-models').fill('33333')
  const effort = dialog.getByRole('combobox', { name: 'Thinking effort', exact: true })
  await effort.click()
  await page.getByRole('option', { name: 'Minimal', exact: true }).click()
  assert.equal(await effort.innerText(), 'Minimal')
  assert.equal(await dialog.getByText('33333', { exact: true }).count(), 0)
  await dialog.locator('#ep-models').fill('33333, other')
  await dialog.getByText('Thinking effort', { exact: true }).waitFor()
  assert.equal(await dialog.getByRole('combobox', { name: 'Thinking effort · 33333' }).innerText(), 'Minimal')
  assert.equal(await dialog.getByRole('combobox', { name: 'Thinking effort · other' }).innerText(), 'Default')
  for (const service of ['Ollama', 'LM Studio', 'vLLM', 'mlx-lm', 'llama.cpp']) {
    await button(page, service).click()
    assert.equal(await dialog.locator('#ep-name').inputValue(), service)
    assert.equal(await dialog.locator('#ep-format').innerText(), ['Ollama', 'LM Studio'].includes(service) ? 'reasoning_effort' : 'chat_template_kwargs')
  }
  await dialog.locator('#ep-name').fill('Lab GPU')
  await dialog.locator('#ep-url').fill('j')
  await dialog.locator('#ep-models').fill('deepseek-flash, qwen3:32b')
  assert.ok(await add.isDisabled())
  await dialog.locator('#ep-url').fill('http://127.0.0.1:1/v1')
  await dialog.locator('svg title').filter({ hasText: 'DeepSeek' }).waitFor({ state: 'attached' })
  await pick('#ep-api', 'OpenAI Responses')
  assert.equal(await dialog.locator('#ep-format').innerText(), 'Automatic')
  await pick('#ep-api', 'OpenAI Chat Completions')
  await pick('#ep-format', 'Custom JSON')
  const json = dialog.locator('#ep-fields')
  for (const invalid of ['{', '[]', '{"model":"another"}']) {
    await json.fill(invalid)
    assert.ok(await add.isDisabled())
  }
  const fields = { chat_template_kwargs: { enable_thinking: true } }
  await json.fill(JSON.stringify(fields))
  await add.click()
  await dialog.waitFor({ state: 'hidden' })
  await card.getByText('Lab GPU').waitFor()
  await card.locator('svg title').filter({ hasText: 'llama.cpp' }).waitFor({ state: 'attached' })
  const endpoint = host.ai.getSettings().customProviders.find(p => p.name === 'Lab GPU')!
  assert.equal(endpoint.localService, 'llamacpp')
  assert.deepEqual(endpoint.thinkingFields, fields)
  assert.equal(endpoint.models.length, 2)
  await card.getByRole('button', { name: 'Edit' }).click()
  assert.deepEqual(JSON.parse(await json.inputValue()), fields)
  await page.setViewportSize({ width: 390, height: 740 })
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth))
  assert.ok(await button(page, 'Save').isVisible())
})

test('Pi runtime only checks on request and never offers npm versions as installers', async t => {
  const isolated = await browser.newContext({ storageState: await context.storageState(), locale: 'en-US' })
  t.after(() => isolated.close())
  const page = await isolated.newPage()
  page.setDefaultTimeout(5000)
  await page.clock.install()
  const methods: string[] = []
  await page.route('**/api/admin/ai/runtime', route => {
    const method = route.request().method()
    methods.push(method)
    return route.fulfill({ json: {
      api: 1, bundled: '1.2.0', versions: ['1.2.0'], current: '1.2.0',
      compatible: null, upstream: method === 'POST' ? '9.9.9' : null, checkedAt: method === 'POST' ? Date.now() : null,
      automatic: false, enabled: false, busy: false, error: null,
    } })
  })
  await page.goto(new URL(url).origin + '/#/admin/ai?setting=pi-runtime')
  const card = page.locator('[data-setting=pi-runtime]')
  await card.getByText('1.2.0', { exact: true }).waitFor()
  assert.doesNotMatch(await card.innerText(), /Latest|available|Manage versions|Automatic Pi updates|Last checked/)
  await page.clock.fastForward(125_000)
  await card.getByRole('button', { name: 'Check for updates' }).click()
  await card.getByText('Latest upstream version · 9.9.9').waitFor()
  await page.clock.fastForward(125_000)
  assert.equal(await card.getByRole('button').count(), 1)
  assert.deepEqual(methods, ['GET', 'POST'])
})

test('Pi runtime follows an opted-in update, resumes a download on entry and stops reading once idle', async t => {
  const isolated = await browser.newContext({ storageState: await context.storageState(), locale: 'en-US' })
  t.after(() => isolated.close())
  const page = await isolated.newPage()
  page.setDefaultTimeout(6000)
  await page.clock.install()
  const status = {
    api: 1, bundled: '1.2.0', versions: ['1.2.0'], current: '1.2.0',
    compatible: null, upstream: null, checkedAt: null, automatic: false, enabled: true, busy: false, error: null,
  }
  const actions: unknown[] = []
  let reads = 0
  let complete = false
  await page.route('**/api/admin/ai/runtime', route => {
    if (route.request().method() === 'POST') {
      actions.push(route.request().postDataJSON())
      status.automatic = true
      return route.fulfill({ json: status })
    }
    reads++
    if (complete) status.current = '1.12.0'
    return route.fulfill({ json: status.automatic && !complete
      ? { ...status, target: '1.12.0', busy: true, download: { received: 10, total: 50 } }
      : status })
  })
  await page.goto(new URL(url).origin + '/#/admin/ai')
  const card = page.locator('[data-setting=pi-runtime]')
  await card.getByRole('switch').click()
  await card.getByRole('switch', { checked: true }).waitFor()
  await page.clock.fastForward(6000)
  await card.getByText(/Downloading Pi 1.12.0/).waitFor()
  await page.reload()
  await card.getByRole('button', { name: 'View progress' }).click()
  const dialog = page.getByRole('dialog', { name: 'Switch Pi version' })
  await dialog.getByText('20%').waitFor()
  complete = true
  await dialog.getByText('Pi 1.12.0 is now active').waitFor()
  const finished = reads
  await page.clock.fastForward(120_000)
  await dialog.getByRole('button', { name: 'Done' }).click()
  assert.equal(reads, finished)
  assert.deepEqual(actions, [{ action: 'automatic', enabled: true }])
})

test('Pi versions offer only the bundled fallback offline when no signed list is available', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const status = {
    api: 1, bundled: '1.2.0', versions: ['1.2.0'], current: '1.12.0', previous: '1.11.0',
    compatible: null, upstream: null, checkedAt: null, automatic: false, enabled: true, busy: false, error: null,
  }
  const actions: unknown[] = []
  await page.route('**/api/admin/ai/runtime', async route => {
    if (route.request().method() === 'POST') {
      actions.push(route.request().postDataJSON())
      status.current = status.bundled
    }
    await route.fulfill({ json: status })
  })
  await page.route('**/api/admin/ai/runtime/1.2.0', route => route.fulfill({ json: {
    current: status.current, target: status.bundled, changes: [], missing: [],
  } }))
  await page.goto(new URL(url).origin + '/#/admin/ai')
  await button(page, 'Manage versions').click()
  const dialog = page.getByRole('dialog', { name: /Pi/ })
  await dialog.getByText('Current', { exact: true }).waitFor()
  await dialog.getByText('2 / 2').waitFor()
  assert.doesNotMatch(await dialog.innerText(), /Cached|1\.11\.0/)
  await dialog.getByRole('button', { name: '1.2.0 Bundled' }).click()
  await dialog.getByText('Model changes').waitFor()
  assert.deepEqual(actions, [])
  await button(page, 'Switch version').click()
  await dialog.getByText('Pi 1.2.0 is now active').waitFor()
  await dialog.getByRole('button', { name: 'Done' }).click()
  await page.locator('[data-setting=pi-runtime]').getByText('1.2.0', { exact: true }).waitFor()
  assert.deepEqual(actions, [{ action: 'bundled' }])
})

test('Pi versions check the signed list, compare models, show progress in the dialog and switch back offline', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const downloads: string[] = JSON.parse(await fs.readFile('apps/server/scripts/pi-versions.json', 'utf8'))
  const server = JSON.parse(await fs.readFile('apps/server/package.json', 'utf8'))
  const bundled: string = server.dependencies['@earendil-works/pi-ai']
  const [latest, intermediate] = downloads as [string, string]
  const status = {
    api: 1, bundled, versions: [bundled], current: bundled,
    compatible: null as string | null, upstream: null as string | null, checkedAt: null as number | null,
    automatic: true, enabled: true, busy: false, error: null as string | null,
  }
  const actions: unknown[] = []
  const downloaded = Promise.withResolvers<void>()
  let reads = 0
  let fail = true
  let previews = 0
  await page.route('**/api/admin/ai/runtime/*', async route => {
    previews++
    await route.fulfill({ json: {
      current: status.current, target: route.request().url().split('/').at(-1), missing: [],
      changes: [{ provider: 'openrouter', before: 2, after: 1, added: [], removed: ['model-a'] }],
    } })
  })
  await page.route('**/api/admin/ai/runtime', async route => {
    if (route.request().method() === 'POST') {
      const action = route.request().postDataJSON()
      actions.push(action)
      status.error = null
      if (action.action === 'check') {
        Object.assign(status, { versions: [bundled, ...downloads], compatible: latest, upstream: '9.9.9', checkedAt: Date.now() })
      } else {
        if (action.action === 'install') {
          status.busy = true
          await downloaded.promise
          status.busy = false
        }
        if (fail) {
          status.error = 'Download interrupted'
          fail = false
        } else {
          status.current = action.version ?? bundled
          status.automatic = false
        }
      }
    } else reads++
    await route.fulfill({ json: { ...status, download: status.busy ? { received: 3, total: 4 } : undefined } })
  })
  await page.goto(new URL(url).origin + '/#/admin/ai')
  const card = page.locator('[data-setting=pi-runtime]')
  const changelog = card.getByRole('link', { name: 'Pi changelog', exact: true })
  await changelog.waitFor()
  assert.equal(await changelog.innerText(), 'Pi changelog')
  assert.equal(await changelog.getAttribute('href'), `https://github.com/earendil-works/pi/blob/v${bundled}/packages/agent/CHANGELOG.md`)
  const manage = card.getByRole('button', { name: 'Manage versions' })
  const dialog = page.getByRole('dialog', { name: /Pi/ })
  await manage.click()
  await dialog.getByText('1 / 1').waitFor()
  assert.equal(reads, 1)
  assert.deepEqual(actions, [])
  await dialog.getByRole('button', { name: 'Check for updates' }).click()
  await dialog.getByText('3 / 3').waitFor()
  await dialog.getByRole('button', { name: latest + ' Latest', exact: true }).waitFor()
  assert.equal(await dialog.getByRole('button', { name: /9\.9\.9/ }).count(), 0)
  assert.equal(previews, 0)
  const search = dialog.getByPlaceholder('Search versions…')
  await search.fill('v1.11')
  await dialog.getByText('1 / 3').waitFor()
  await search.press('Enter')
  await dialog.getByText('Model changes').click()
  const footer = dialog.locator('[data-slot=dialog-footer]')
  assert.equal(await footer.getByRole('link').count(), 0)
  assert.doesNotMatch(await footer.innerText(), /Applies to all users|changelog/i)
  assert.deepEqual(await footer.getByRole('button').allTextContents(), ['Cancel', 'Switch version'])
  await dialog.locator('summary').filter({ hasText: 'openrouter' }).click()
  await dialog.getByText('2 → 1', { exact: true }).waitFor()
  await dialog.getByText('This switch turns off automatic updates.').waitFor()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  assert.deepEqual(actions, [{ action: 'check' }])
  await dialog.getByRole('button', { name: intermediate }).click()
  await button(page, 'Switch version').click()
  await dialog.getByText('75%', { exact: true }).waitFor()
  assert.equal(await dialog.getByRole('progressbar').getAttribute('aria-valuenow'), '75')
  const centered = await dialog.getByRole('progressbar').evaluate(bar => {
    const group = bar.parentElement!.getBoundingClientRect()
    const body = bar.parentElement!.parentElement!.getBoundingClientRect()
    return Math.abs(group.top + group.bottom - body.top - body.bottom) <= 2 &&
      Math.abs(group.left + group.right - body.left - body.right) <= 2
  })
  assert.ok(centered)
  assert.equal(await card.locator('button').filter({ hasText: '75%' }).count(), 0)
  await dialog.getByRole('button', { name: 'Run in background' }).click()
  await card.getByRole('button', { name: 'View progress' }).click()
  await dialog.getByText('Downloading Pi ' + intermediate).waitFor()
  downloaded.resolve()
  await dialog.getByRole('alert').filter({ hasText: 'Download interrupted' }).waitFor()
  await dialog.getByText('Pi ' + bundled + ' is still active.').waitFor()
  await dialog.getByRole('button', { name: 'Retry' }).click()
  await dialog.getByText('Pi ' + intermediate + ' is now active').waitFor()
  await dialog.getByRole('button', { name: 'Done' }).click()
  await card.getByText(intermediate, { exact: true }).waitFor()
  assert.equal(await changelog.getAttribute('href'), `https://github.com/earendil-works/pi/blob/v${intermediate}/packages/agent/CHANGELOG.md`)
  for (const version of [latest, intermediate, bundled, latest, bundled]) {
    await manage.click()
    await dialog.getByRole('button', { name: version }).click()
    await button(page, 'Switch version').click()
    await dialog.getByText('Pi ' + version + ' is now active').waitFor()
    await dialog.getByRole('button', { name: 'Done' }).click()
    await card.getByText(version, { exact: true }).waitFor()
  }
  assert.deepEqual(actions, [
    { action: 'check' }, { action: 'install', version: intermediate }, { action: 'install', version: intermediate },
    { action: 'install', version: latest }, { action: 'install', version: intermediate },
    { action: 'bundled' }, { action: 'install', version: latest }, { action: 'bundled' },
  ])
})

test('Pi versions keep search and actions visible on mobile and block missing Auto models', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  await page.setViewportSize({ width: 375, height: 600 })
  const versions = Array.from({ length: 80 }, (_, i) => '1.' + (i + 1) + '.0')
  await page.route('**/api/admin/ai/runtime', route => route.fulfill({ json: {
    api: 1, bundled: '1.2.0', versions, current: '1.11.0',
    compatible: '1.80.0', upstream: '1.80.0', checkedAt: Date.now(), automatic: false, enabled: true, busy: false, error: null,
  } }))
  await page.route('**/api/admin/ai/runtime/*', route => route.fulfill({ json: {
    current: '1.11.0', target: '1.7.0', missing: ['provider/missing'], changes: [],
  } }))
  await page.goto(new URL(url).origin + '/#/admin/ai')
  await button(page, 'Manage versions').click()
  const dialog = page.getByRole('dialog', { name: 'Pi versions' })
  await dialog.getByText('Other versions').waitFor()
  assert.deepEqual(await dialog.locator('span.font-medium.tabular-nums').allTextContents().then(items => items.slice(0, 4)),
    ['1.80.0', '1.11.0', '1.2.0', '1.79.0'])
  const search = dialog.getByPlaceholder('Search versions…')
  await search.fill('unknown')
  await dialog.getByText('No results').waitFor()
  await search.press('Escape')
  await dialog.getByText('80 / 80').waitFor()
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().bottom <= 600))
  await search.fill('Pi v1.7.0')
  await search.press('ArrowDown')
  await page.keyboard.press('Enter')
  const confirm = page.getByRole('dialog', { name: 'Switch Pi version' })
  await confirm.getByRole('alert').filter({ hasText: 'provider/missing' }).waitFor()
  assert.equal(await button(page, 'Switch version').isDisabled(), true)
})

test('OpenRouter sign-in displays a secret code prompt without any loopback redirect', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  await page.goto(new URL(url).origin + '/#/admin/ai')
  await page.locator('[data-setting="providers"]').getByRole('button', { name: 'Connect', exact: true }).click()
  const dialog = page.getByRole('dialog')
  const openrouter = dialog.getByRole('option', { name: 'OpenRouter', exact: true })
  await openrouter.locator('svg title').filter({ hasText: 'OpenRouter' }).waitFor({ state: 'attached' })
  await dialog.getByRole('option', { name: /Qwen.*Individual/i }).locator('svg title').filter({ hasText: 'Qwen' }).waitFor({ state: 'attached' })
  await openrouter.click()
  await dialog.getByRole('button', { name: /OpenRouter OAuth/ }).click()
  const link = dialog.getByRole('link', { name: 'Open the sign-in page' })
  const target = new URL((await link.getAttribute('href'))!)
  assert.equal(target.origin, 'https://openrouter.ai')
  assert.equal(target.searchParams.has('callback_url'), false)
  await dialog.getByText('Paste the code OpenRouter shows after you sign in').waitFor()
  await dialog.locator('input[type=password]').waitFor()
  assert.doesNotMatch(await dialog.innerText(), /localhost|127\.0\.0\.1|redirect URL/)
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
})

test('Auto routing persists each role’s thinking level and limits it to supported choices', async t => {
  const page = await context.newPage()
  const saved = host.ai.getSettings()
  t.after(async () => {
    await page.close()
    await host.ai.updateSettings({ auto: saved.auto, customProviders: saved.customProviders })
  })
  const model = { id: 'Reasoning', contextWindow: 8192, maxTokens: 2048, reasoning: true }
  await host.ai.updateSettings({ customProviders: [{
    id: 'custom-local', name: 'Local', baseUrl: 'http://127.0.0.1:1/v1',
    models: [model, { ...model, id: 'Simple', reasoning: false }],
  }] })
  await page.goto(new URL(url).origin + '/#/admin/ai')
  const combo = (name: string) => page.getByRole('combobox', { name, exact: true })
  const pick = async (name: string, option: string) => {
    await combo(name).click()
    await page.getByRole('option').filter({ hasText: option }).click()
    await page.locator('#thinking-judge:not(:disabled)').waitFor()
  }
  for (const role of ['Judge model', 'Light model', 'Strong model']) await pick(role, 'Reasoning')
  const effort = (role: string) => role + ' model · Thinking'
  assert.equal(await combo(effort('Judge')).innerText(), 'Off')
  assert.equal(await combo(effort('Light')).innerText(), 'Medium')
  assert.equal(await combo(effort('Strong')).innerText(), 'High')
  await combo(effort('Judge')).click()
  assert.deepEqual(await page.getByRole('option').allTextContents(), ['Default · Off', 'Off', 'Minimal', 'Low', 'Medium', 'High'])
  await page.keyboard.press('Escape')
  await pick(effort('Judge'), 'Minimal')
  await pick(effort('Light'), 'Low')
  await pick(effort('Strong'), 'Medium')
  await page.reload()
  for (const [role, level] of [['Judge', 'Minimal'], ['Light', 'Low'], ['Strong', 'Medium']] as const) {
    assert.equal(await combo(effort(role)).innerText(), level)
  }
  await pick('Strong model', 'Simple')
  assert.ok(await combo(effort('Strong')).isDisabled())
  assert.equal(await combo(effort('Strong')).innerText(), 'Off')
  await pick('Strong model', 'Reasoning')
  assert.equal(await combo(effort('Strong')).innerText(), 'High')
  assert.equal(host.ai.getSettings().auto.judge?.thinkingLevel, 'minimal')
  await pick(effort('Judge'), 'Default')
  assert.equal(host.ai.getSettings().auto.judge?.thinkingLevel, undefined)

  // Simulate a catalog change. The admin's explicit Light override survives
  // while the two default roles follow the new range.
  await page.route('**/api/admin/ai/models', async route => {
    const models = await (await route.fetch()).json()
    for (const m of models) if (m.id === 'Reasoning') m.thinkingLevels = ['off', 'low', 'medium', 'high', 'xhigh', 'max']
    await route.fulfill({ json: models })
  })
  await page.reload()
  assert.equal(await combo(effort('Judge')).innerText(), 'Off')
  assert.equal(await combo(effort('Light')).innerText(), 'Low')
  assert.equal(await combo(effort('Strong')).innerText(), 'High')
  await combo(effort('Strong')).click()
  assert.deepEqual(await page.getByRole('option').allTextContents(), ['Default · High', 'Off', 'Low', 'Medium', 'High'])
  await page.keyboard.press('Escape')
  await pick(effort('Light'), 'Default')
  assert.equal(await combo(effort('Light')).innerText(), 'Medium')
  for (const role of ['Judge', 'Light', 'Strong']) {
    const left = (await combo(role + ' model').boundingBox())!
    const right = (await combo(effort(role)).boundingBox())!
    assert.ok(Math.abs(left.y - right.y) < 2 && right.x > left.x + left.width)
  }
  await page.setViewportSize({ width: 390, height: 690 })
  await combo('Strong model').click()
  const popup = page.locator('[data-slot=popover-content][data-state=open]')
  await popup.evaluate(el => Promise.all(el.getAnimations().map((a: { finished: Promise<unknown> }) => a.finished)))
  const rect = (await popup.boundingBox())!
  assert.ok(rect.x >= 0 && rect.x + rect.width <= 390, JSON.stringify(rect))
  await page.keyboard.press('Escape')
  await popup.waitFor({ state: 'hidden' })
  await combo('Judge model').click()
  await button(page, 'Clear · Judge model').click()
  await combo('Judge model').getByText('Choose a model…').waitFor()
  await page.reload()
  await combo('Judge model').getByText('Choose a model…').waitFor()
  await page.locator('#thinking-judge:disabled').waitFor()
  assert.equal(await combo(effort('Light')).innerText(), 'Medium')
  assert.equal(host.ai.getSettings().auto.judge, null)
  assert.equal(host.ai.getSettings().auto.light?.id, 'Reasoning')
  assert.equal(host.ai.getSettings().auto.strong?.id, 'Reasoning')
})

test('Overview shows a single project total for CPU and memory, including on hover', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const MB = 1024 ** 2
  for (let i = 4; i >= 0; i--) {
    await host.monitor.record({
      projectCpu: 125 - i, projectMem: (833 - i) * MB, compilerCorePct: 4, compilerCpus: 2,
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
  const cpu = page.locator('section').filter({ has: page.getByRole('heading', { name: 'CPU', exact: true }) })
  await cpu.getByText('1.25 cores', { exact: true }).waitFor()
  await memory.getByText('833 MB', { exact: true }).waitFor()
  await memory.locator('svg text').filter({ hasText: / MB$/ }).first().waitFor()
  await cpu.locator('svg text').filter({ hasText: /^0$/ }).first().waitFor()
  for (const panel of [cpu, memory]) {
    assert.doesNotMatch(await panel.innerText(), /%|limit|ColTex server|1.0 GB|2 CPUs/)
    assert.equal(await panel.locator('p').count(), 0)
    const line = panel.locator('path.recharts-area-curve')
    await line.first().waitFor()
    assert.equal(await line.count(), 1)
    const bounds = (await line.boundingBox())!
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
    await panel.getByText('ColTex total', { exact: true }).waitFor()
    assert.doesNotMatch(await panel.innerText(), /Compiler|0\.04 cores|256 MB/)
    await page.mouse.move(0, 0)
  }
  assert.equal(await page.getByRole('progressbar').count(), 0)
  assert.equal(await page.getByText(/PostgreSQL \+ Valkey/).count(), 0)
  assert.equal(await page.getByText('Disk (data directory)').count(), 0)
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
  await page.getByText('Connected as Author', { exact: true }).waitFor()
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
  await field.waitFor()
  const chat = page.locator('[data-tool=chat]')
  const fieldBox = (await field.boundingBox())!
  assert.ok(fieldBox.height >= 64)
  assert.ok((await button(page, 'Send').boundingBox())!.y >= fieldBox.y + fieldBox.height)
  const bounds = (await chat.boundingBox())!
  await page.mouse.move(bounds.x + bounds.width, 300)
  await page.mouse.down()
  await page.mouse.move(1000, 300, { steps: 10 })
  await page.mouse.up()
  assert.ok((await chat.boundingBox())!.width > 800)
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

test('Escape dismisses people suggestions before closing the share dialog', async t => {
  const page = await editor()
  t.after(() => page.close())
  await page.route('**/api/users/search?*', route => route.fulfill({
    json: [{ id: 'another-user', name: 'Another author', email: 'another@example.test' }],
  }))
  await button(page, 'Share').click()
  const dialog = page.getByRole('dialog')
  const search = dialog.locator('input[role=combobox]')
  await search.fill('another')
  await dialog.getByRole('listbox').waitFor()
  await search.press('Escape')
  await dialog.getByRole('listbox').waitFor({ state: 'detached' })
  assert.equal(await search.inputValue(), 'another')
  await search.press('Escape')
  await dialog.waitFor({ state: 'detached' })
})

test('Font size accepts typed integers and steps within the safe range without a menu', async t => {
  const page = await editor()
  t.after(() => page.close())
  const dialog = page.getByRole('dialog', { name: 'Project settings' })
  const input = dialog.getByRole('spinbutton', { name: 'Font size' })
  const up = button(page, 'Increase font size')
  const down = button(page, 'Decrease font size')
  const open = async () => {
    await button(page, 'Settings').click()
    await button(page, 'Appearance').click()
    await input.waitFor()
  }
  const enter = async (value: string, key = 'Enter') => {
    await input.fill(value)
    await input.press(key)
  }
  await open()
  const initial = await input.inputValue()
  assert.equal(initial, '16')
  await enter('19')
  assert.equal(await input.inputValue(), '19')
  const editorSize = () => page.locator('#editor .cm-editor').first().evaluate(el => el.ownerDocument.defaultView!.getComputedStyle(el).fontSize)
  assert.equal(await editorSize(), '19px')
  await up.click()
  assert.equal(await input.inputValue(), '20')
  await down.click()
  await input.press('ArrowDown')
  assert.equal(await input.inputValue(), '18')
  await input.press('ArrowUp')
  for (const value of ['16.5', '1e2', '-5', '100', '9', '37', '40', '48', '']) {
    await enter(value, 'Tab')
    assert.equal(await input.inputValue(), '19')
  }
  await enter('36')
  assert.ok(await up.isDisabled())
  await input.press('ArrowUp')
  assert.equal(await input.inputValue(), '36')
  await enter('10')
  assert.ok(await down.isDisabled())
  await input.press('ArrowDown')
  assert.equal(await input.inputValue(), '10')
  await enter('21', 'Escape')
  assert.equal(await input.inputValue(), '10')
  assert.equal(await dialog.getAttribute('data-state'), 'open')
  assert.equal(await page.getByRole('listbox').count(), 0)
  await input.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  await page.reload()
  await button(page, 'Find in PDF').waitFor()
  await open()
  assert.equal(await input.inputValue(), '10')
  await enter(initial)
})

test('a submission wrapper stays selected on open, body edits, explicit pinning and reload', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const base = new URL(url).origin
  const { id } = await (await page.request.post(base + '/api/projects', { data: { name: 'Anonymous' } })).json()
  const api = base + '/api/projects/' + id
  const write = async (name: string, data: string) => {
    const response = await page.request.put(api + '/files/' + name, { data, headers: { 'content-type': 'text/plain' } })
    assert.equal(response.status(), 204)
  }
  const body = '\\documentclass{article}\n\\begin{document}\n\\ifdefined\\blind Anonymous\\else Author\\fi\n\\end{document}'
  await write('main.tex', '\\def\\blind{1}\n\\input{paper.tex}')
  await write('paper.tex', body)
  await write('other.tex', '\\input{paper.inc}')
  await write('paper.inc', body)
  const expectBuild = async (root: string, action: () => Promise<unknown>) => {
    const response = page.waitForResponse(r => r.url() === api + '/compile')
    await action()
    assert.equal((await (await response).json()).rootFile, root)
  }
  await expectBuild('main.tex', () => page.goto(base + '/#/project/' + id))
  await page.getByRole('treeitem').filter({ hasText: 'paper.tex' }).click()
  await active(page, 'paper.tex').waitFor()
  await page.locator('.cm-content').first().click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.insertText(' % edited')
  await expectBuild('main.tex', () => button(page, 'Recompile').click())
  await button(page, 'Settings').click()
  const main = page.getByRole('combobox', { name: 'Main document' })
  await main.click()
  assert.deepEqual(await page.getByRole('option').allTextContents(), ['Automatic', 'main.tex', 'paper.tex', 'other.tex'])
  await expectBuild('other.tex', () => page.getByRole('option', { name: 'other.tex' }).click())
  await expectBuild('other.tex', () => page.reload())
  await button(page, 'Settings').click()
  assert.equal(await main.innerText(), 'other.tex')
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
  assert.equal(await dialog.getByText('Compile target').count(), 0)
  assert.equal(await dialog.getByText('main.tex', { exact: true }).count(), 0)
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
  assert.equal(await dialog.getByText('Compile target').count(), 0)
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

test('membership changes reach the open file, including an unacknowledged draft', async t => {
  const request = context.request
  const base = new URL(url).origin + '/api'
  const email = 'second@lab.test'
  const invite = await (await request.post(base + '/admin/invites', { data: { email } })).json()
  const guest = await browser.newContext({ viewport: { width: 1360, height: 850 }, locale: 'en-US' })
  guest.setDefaultTimeout(6000)
  const owner = await context.newPage()
  t.after(async () => { await guest.close(); await owner.close() })
  assert.ok((await guest.request.post(base + '/invites/' + invite.token + '/accept', {
    data: { name: 'Second', email, password: 'Testing-only-002' },
  })).ok())
  const project = await (await request.post(base + '/projects', { data: { name: 'Role testing' } })).json()
  const members = base + '/projects/' + project.id + '/members'
  const member = await (await request.post(members, { data: { email, role: 'editor' } })).json()
  const change = async (role: string) => {
    const res = await request.patch(members + '/' + member.userId, { data: { role } })
    assert.equal(res.status(), 204)
  }
  const page = await guest.newPage()
  page.on('pageerror', error => errors.push(error.message))
  // Hold only the old session's updates. Reauthentication uses a fresh document session.
  let pauseWrites = false
  await page.routeWebSocket('**/api/collab', ws => {
    const server = ws.connectToServer()
    ws.onMessage(message => {
      if (pauseWrites && Buffer.from(message).includes('private draft')) return
      server.send(message)
    })
  })
  for (const p of [owner, page]) {
    await p.goto(new URL(url).origin + '/#/project/' + project.id)
    await p.locator('.cm-content').first().waitFor()
    await p.getByText('Saved', { exact: true }).waitFor()
  }
  const source = page.locator('.cm-content').first()
  const readonly = page.getByText('Read only', { exact: true })
  const insert = async (text: string) => {
    await source.focus()
    await page.keyboard.press('ControlOrMeta+Home')
    await page.keyboard.insertText(text)
  }
  await insert('% synced\n')
  await owner.locator('.cm-content').getByText('% synced', { exact: true }).first().waitFor()
  await page.getByText('Saved', { exact: true }).waitFor()
  await change('viewer')
  await readonly.waitFor()
  await source.waitFor()
  await insert('read only test')
  assert.doesNotMatch(await source.innerText(), /read only test/)
  await change('editor')
  await readonly.waitFor({ state: 'hidden' })
  await page.getByText('Saved', { exact: true }).waitFor()
  await insert('% restored\n')
  await owner.locator('.cm-content').getByText('% restored', { exact: true }).first().waitFor()
  await page.getByText('Saved', { exact: true }).waitFor()
  pauseWrites = true
  await insert('% private draft\n')
  await page.getByText('Saving…', { exact: true }).waitFor()
  await change('viewer')
  await readonly.waitFor()
  pauseWrites = false
  const download = button(page, 'Download copy')
  await download.waitFor()
  await page.getByRole('link', { name: 'Back to workspace' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click()
  await download.waitFor()
  const file = page.waitForEvent('download')
  await download.click()
  assert.match(await fs.readFile(await (await file).path(), 'utf8'), /private draft/)
  assert.doesNotMatch(await owner.locator('.cm-content').first().innerText(), /private draft/)
  await change('editor')
  await readonly.waitFor({ state: 'hidden' })
  await page.getByText('Saved', { exact: true }).waitFor()
  await insert('% edit again\n')
  await owner.locator('.cm-content').getByText('% edit again', { exact: true }).first().waitFor()
  assert.doesNotMatch(await owner.locator('.cm-content').first().innerText(), /private draft/)
  await button(page, 'Discard draft').click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Discard' }).click()
  await download.waitFor({ state: 'hidden' })
  await change('reviewer')
  await page.getByText('Reviewing', { exact: true }).first().waitFor()
  await change('viewer')
  await readonly.waitFor()
  await change('editor')
  await readonly.waitFor({ state: 'hidden' })
  await page.getByText('Saved', { exact: true }).waitFor()
})

test('repeated navigation, visual paragraphs and reference retries', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  let lookups = 0
  page.on('request', req => { if (req.url().endsWith('/references')) lookups++ })
  const base = new URL(url).origin
  const project = await (await page.request.post(base + '/api/projects', { data: { name: 'Navigation' } })).json()
  const write = await page.request.put(base + '/api/projects/' + project.id + '/files/chapter.tex', {
    data: 'First line\nSecond line\nThird line\n', headers: { 'content-type': 'text/plain' },
  })
  assert.ok(write.ok())
  await page.goto(base + '/#/project/' + project.id)
  const source = page.locator('.cm-content').first()
  await source.waitFor()
  for (let i = 0; i < 6; i++) {
    for (const label of ['References', 'Review', 'Chat', 'Search', 'Files']) {
      await button(page, label).click()
      if (label === 'References') await page.getByRole('tab', { name: 'Cite' }).waitFor()
    }
    await page.getByRole('treeitem').filter({ hasText: i % 2 ? 'chapter.tex' : 'main.tex' }).click()
    await source.getByText(i % 2 ? 'First line' : 'Hello, ColTex!', { exact: true }).first().waitFor()
  }
  assert.equal(lookups, 0)
  await page.getByRole('radio', { name: 'Visual' }).click()
  await page.getByText(/press Enter twice/).waitFor()
  await source.focus()
  await page.keyboard.press('ControlOrMeta+Home')
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('Continuation')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('Next paragraph')
  await page.getByRole('radio', { name: 'Code' }).click()
  const lines = await source.locator('.cm-line').allTextContents()
  assert.deepEqual(lines.slice(0, 4), ['First line', 'Continuation', '', 'Next paragraph'])
  await button(page, 'References').click()
  await page.getByRole('tab', { name: 'Add', exact: true }).click()
  const query = page.getByRole('textbox', { name: 'Search for a paper' })
  const id = '10.1000/test'
  await page.route('**/references/search?*', route => route.fulfill({ json: {
    hits: [{ source: 'crossref', id, doi: id, title: 'Sample work', authors: ['A. Author'], year: 2025, venue: null }],
    unavailable: [],
  } }))
  let imports = 0
  await page.route('**/references/doi', async route => {
    imports++
    if (imports === 1) return route.fulfill({ status: 400, json: { error: 'Could not reach doi.org' } })
    return route.fulfill({ json: {
      key: 'Sample_2025', path: 'references.bib', entry: '@article{Sample_2025,\n  title = {Sample work}\n}\n',
    } })
  })
  await query.fill('Sample work')
  await query.press('Enter')
  const add = button(page, 'Add “Sample work”')
  await add.click()
  const failure = page.getByText('Could not reach doi.org', { exact: true })
  await failure.waitFor()
  await add.click()
  await page.getByText(/Added Sample_2025/).waitFor()
  assert.equal(await failure.isVisible(), false)
  assert.equal(lookups, 1)
  await page.getByText(/Journal missing/).waitFor()
  assert.equal(imports, 2)
})


test('a large review list stays current after edits and keeps decisions on the latest ids', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const base = new URL(url).origin
  const project = await (await page.request.post(base + '/api/projects', { data: { name: 'Large review' } })).json()
  const text = Array.from({ length: 200 }, (_, i) => `Line ${i + 1} lorem ipsum dolor sit amet ${i}`).join('\n') + '\n'
  const write = await page.request.put(base + '/api/projects/' + project.id + '/files/main.tex', {
    data: text, headers: { 'content-type': 'text/plain' },
  })
  assert.ok(write.ok())
  const resolved = await (await page.request.get(base + '/api/projects/' + project.id + '/docs/resolve?path=main.tex')).json() as { docId: string }
  const docId = resolved.docId
  const conn = await host.collab.hocuspocus.openDirectConnection(`${project.id}/${docId}`)
  const doc = conn.document!
  const ytext = doc.getText(TEXT_KEY)
  doc.transact(() => {
    for (let i = 0; i < 120; i++) {
      const at = text.indexOf(`Line ${i + 10} `)
      if (i % 2 === 0) {
        changesMap(doc).set(`large-${i}`, { type: 'insert', start: relPos(ytext, at, 0), end: relPos(ytext, at + 5 + String(i + 10).length, -1), userId: 'owner', ts: 1000 + i })
      } else {
        // Give every deletion a real tombstone while keeping the visible fixture stable.
        ytext.insert(at, 'Line')
        changesMap(doc).set(`large-${i}`, { type: 'delete', at: relPos(ytext, at, 0), text: 'Line', userId: 'owner', ts: 1000 + i })
        ytext.delete(at, 4)
      }
    }
  })
  await host.collab.flushProject(project.id)
  const at = text.indexOf('Line 8 ')
  const comment = await page.request.post(base + '/api/projects/' + project.id + '/review/threads', {
    data: { docId, start: relPos(ytext, at, 0), end: relPos(ytext, at + 6, -1), content: 'Watch this anchor' },
  })
  assert.equal(comment.status(), 201)
  await conn.disconnect()

  await page.goto(`${base}/#/project/${project.id}`)
  const source = page.locator('.cm-content').first()
  await source.waitFor()
  await source.locator('.cm-line').nth(5).click()
  await button(page, 'Review').click()
  const list = page.locator('[data-review-list]')
  await list.waitFor()
  const accept = list.locator('button[aria-label="Accept"]')
  await accept.first().waitFor()
  const countBefore = await accept.count()
  assert.equal(countBefore, 120)
  const target = list.locator('[data-focused]').filter({ has: page.locator('ins').filter({ hasText: /^Line 50$/ }) })
  const thread = list.locator('[data-focused]').filter({ hasText: 'Watch this anchor' })
  await thread.getByText('L8', { exact: true }).waitFor()
  await target.getByText(/line 50\b/).waitFor()

  // Move both anchors without changing their line numbers or displayed text.
  await source.locator('.cm-line').nth(5).click()
  await page.keyboard.press('Home')
  await page.keyboard.insertText('prefix ')
  await thread.getByText('L8', { exact: true }).click()
  assert.equal(await source.evaluate(el => el.ownerDocument.getSelection()?.toString()), 'Line 8')
  await target.locator('ins').click()
  assert.equal(await source.evaluate(el => el.ownerDocument.getSelection()?.toString()), 'Line 50')

  await page.keyboard.press('ControlOrMeta+Home')
  await source.locator('.cm-line').filter({ hasText: 'prefix ' }).first().click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Enter')
  await target.getByText(/line 51\b/).waitFor()
  await thread.getByText('L9', { exact: true }).waitFor()

  const endpoint = base + '/api/projects/' + project.id + '/review'
  const ids = async () => {
    const result = await (await page.request.get(endpoint)).json() as { changes: { id: string }[] }
    return result.changes.map(c => c.id).sort()
  }
  const expected = (await ids()).filter(id => id !== 'large-40')
  assert.equal(expected.length, 119)
  const decision = page.waitForResponse(r => r.url() === endpoint + '/changes/accept')
  await target.getByRole('button', { name: 'Accept', exact: true }).click()
  const response = await decision
  assert.equal(response.status(), 200, await response.text())
  assert.deepEqual(response.request().postDataJSON(), { docId, ids: ['large-40'] })
  await target.waitFor({ state: 'detached' })
  assert.deepEqual(await ids(), expected)
  assert.equal(await accept.count(), countBefore - 1)
})

test('a long revision keeps its entire text and can be rejected or accepted', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const base = new URL(url).origin
  const projects = base + '/api/projects'
  const { id } = await (await page.request.post(projects, { data: { name: 'Long change' } })).json()
  const project = projects + '/' + id
  const original = 'x'.repeat(2047) + '😀' + '中文 text\n'.repeat(2500) + 'last line'
  const replacement = 'updated text\n'.repeat(1800) + 'final characters'
  assert.ok((await page.request.put(project + '/files/main.tex', {
    data: original, headers: { 'content-type': 'text/plain' },
  })).ok())
  assert.ok((await page.request.put(project + '/review/track-changes', {
    data: { everyone: true, users: [] },
  })).ok())
  const { docId } = await (await page.request.get(project + '/docs/resolve?path=main.tex')).json()
  const conn = await host.collab.hocuspocus.openDirectConnection(id + '/' + docId)
  t.after(() => conn.disconnect())
  const doc = conn.document!
  await page.goto(base + '/#/project/' + id)
  const source = page.locator('.cm-content').first()
  await source.waitFor()
  await button(page, 'Review').click()
  const list = page.locator('[data-review-list]')
  for (const decision of ['Reject', 'Accept']) {
    await source.focus()
    await page.keyboard.press('ControlOrMeta+a')
    await source.evaluate((el, text) => {
      const view = el.ownerDocument.defaultView!
      const data = new view.DataTransfer()
      data.setData('text/plain', text)
      el.dispatchEvent(new view.ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    }, replacement)
    await list.locator('del').waitFor()
    assert.equal(await list.locator('del').textContent(), original.replaceAll('\n', '↵ '))
    assert.equal(await list.locator('ins').textContent(), replacement.replaceAll('\n', '↵ '))
    const last = list.locator('ins span').last()
    await last.scrollIntoViewIfNeeded()
    assert.ok((await last.textContent())?.endsWith('final characters'))
    await list.getByRole('button', { name: decision, exact: true }).click()
    await list.locator('del').waitFor({ state: 'detached' })
    assert.equal(changesMap(doc).size, 0)
    assert.equal(doc.getText(TEXT_KEY).toString(), decision === 'Accept' ? replacement : original)
  }
})

test('help opens a linked section, copies the example and searches locally on desktop and mobile', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  const origin = new URL(url).origin
  await page.goto(origin + '/#/help')
  await page.locator('article .katex').first().waitFor()
  await page.locator('body').evaluate(el => Object.defineProperty(el.ownerDocument.defaultView!.navigator, 'clipboard', {
    value: { writeText: async (value: string) => { el.setAttribute('data-copied', value) } },
  }))
  await button(page, 'Copy').click()
  assert.equal(await page.locator('body').getAttribute('data-copied'), await page.locator('article pre').textContent())
  await page.locator('#doc-write button').click()
  assert.equal(await page.locator('body').getAttribute('data-copied'), origin + '/#/help/getting-started?section=write')
  await page.locator('aside a[href$="section=share"]').click()
  await page.locator('aside a[aria-current="location"][href$="section=share"]').waitFor()
  await page.keyboard.press('Control+k')
  const input = page.getByRole('combobox')
  await input.fill('overleaf latexmkrc')
  await page.getByRole('option', { name: /Import a ZIP/ }).waitFor()
  await input.press('Enter')
  await page.waitForURL('**/#/help/projects?section=import')
  await page.locator('aside a[aria-current="location"][href$="section=import"]').waitFor()
  await page.goBack()
  await page.waitForURL('**/#/help/getting-started?section=share')
  await page.locator('#doc-share').waitFor()
  await page.locator('article').evaluate(async article => {
    const chapter = article.closest('.overflow-y-auto')?.firstElementChild
    await Promise.allSettled((chapter?.getAnimations() ?? []).map((animation: { finished: Promise<unknown> }) => animation.finished))
    const frame = article.ownerDocument.defaultView!.requestAnimationFrame.bind(article.ownerDocument.defaultView)
    await new Promise<void>(resolve => frame(() => frame(() => resolve())))
  })
  await page.locator('aside a[aria-current="location"][href$="section=share"]').waitFor()

  await page.setViewportSize({ width: 360, height: 740 })
  await page.locator('details summary').click()
  await page.locator('details a[href$="section=compile"]').click()
  await page.waitForURL('**/#/help/getting-started?section=compile')
  await page.waitForFunction(el => el.getBoundingClientRect().top < 130, await page.locator('#doc-compile').elementHandle())
  assert.equal(await page.locator('article').evaluate(e => e.scrollWidth <= e.clientWidth), true)
  await button(page, 'Search help').click()
  await input.fill('no-such-help-section')
  await page.getByText('No results').waitFor()
  await input.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
})

test('help navigation and search respect the member view', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  await page.route('**/api/auth/get-session*', async route => {
    const response = await route.fetch()
    const session = await response.json()
    session.user.role = 'user'
    await route.fulfill({ response, json: session })
  })
  await page.goto(new URL(url).origin + '/#/help/collaboration')
  await page.locator('#doc-invite').waitFor()
  assert.equal(await page.locator('a[href="#/help/admin"],a[href="#/help/deployment"]').count(), 0)
  await button(page, 'Search help').click()
  await page.getByRole('combobox').fill('Zotero')
  await page.getByRole('option').first().waitFor()
  await page.getByRole('combobox').fill('cloudflared')
  await page.getByText('No results').waitFor()
})

test('help moves the article as well as its active link on same-chapter navigation', async t => {
  const page = await context.newPage()
  t.after(() => page.close())
  await page.goto(new URL(url).origin + '/#/help/ai')
  const link = (id: string) => page.locator(`aside a[href$="section=${id}"]`)
  async function atSection(id: string) {
    await page.waitForURL('**/#/help/ai?section=' + id)
    // A changed URL and aria-current alone can mask a detached heading.
    await page.waitForFunction(el => {
      const y = el.getBoundingClientRect().top - el.closest('.overflow-y-auto')!.getBoundingClientRect().top
      return y >= 30 && y <= 34
    }, await page.locator('#doc-' + id).elementHandle())
    assert.equal(await link(id).getAttribute('aria-current'), 'location')
  }
  await link('skills').click()
  await atSection('skills')
  await page.locator('article').evaluate(el => { el.closest('.overflow-y-auto')!.scrollTop = 0 })
  await page.locator('aside a[aria-current="location"][href$="section=overview"]').waitFor()
  await link('skills').click()
  await atSection('skills')

  await button(page, 'Search help').click()
  await page.getByRole('combobox').fill('permissions')
  await page.getByRole('option', { name: /Agent › Permissions/ }).click()
  await atSection('permissions')
  await page.goBack()
  await atSection('skills')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.reload()
  await atSection('skills')
  await link('permissions').click()
  await atSection('permissions')
  await page.locator('article a[rel=prev]').click()
  await page.locator('article #doc-compare').waitFor()
  await page.locator('article a[rel=next]').click()
  await page.locator('article #doc-skills').waitFor()
})

test('an upgrade warns both editors, freezes input and resumes with the last edit', async () => {
  const page = await editor()
  const peer = await editor()
  const pages = [page, peer]
  const marker = 'FINALUPGRADEEDIT'
  const busy = {}
  const dialog = (tab: Page) => tab.getByRole('dialog', { name: 'System upgrade in progress' })
  let pending: Promise<void> | undefined
  try {
    await host.upgrade.command('announce')
    const sizes = await Promise.all(pages.map(async tab => {
      await tab.getByText('Editing will pause shortly').waitFor()
      return tab.locator('.upgrade-notice').evaluate(n => [n.offsetWidth, n.offsetHeight])
    }))
    host.upgrade.begin(busy)
    pending = host.upgrade.command('freeze', 15000, 3000)
    await Promise.all(pages.map(async (tab, i) => {
      await tab.getByRole('timer').waitFor()
      assert.deepEqual(await tab.locator('.upgrade-notice').evaluate(n => [n.offsetWidth, n.offsetHeight]), sizes[i])
      assert.equal(await tab.getByRole('timer').getAttribute('data-urgent'), 'true')
    }))
    await page.locator('.cm-content').first().click()
    await page.keyboard.insertText(marker)
    await Promise.all(pages.map(async tab => {
      await dialog(tab).getByText(/Please keep this tab open/).waitFor()
      await tab.keyboard.press('Escape')
      await tab.keyboard.type('SHOULDBEBLOCKED')
      assert.ok(await dialog(tab).isVisible())
    }))
    host.upgrade.end(busy)
    await pending
    await Promise.all(pages.map(tab => dialog(tab).getByText(/Your changes are saved/).waitFor()))
    const reloaded = pages.map(tab => tab.waitForEvent('load', { timeout: 16000 }))
    await host.upgrade.command('cancel')
    await Promise.all(reloaded)
    for (const tab of pages) {
      await dialog(tab).waitFor({ state: 'hidden' })
      const content = tab.locator('.cm-content').first()
      await content.waitFor()
      assert.ok((await content.innerText()).includes(marker))
      assert.ok(!(await content.innerText()).includes('SHOULDBEBLOCKED'))
    }
  } finally {
    host.upgrade.end(busy)
    if (host.upgrade.phase !== 'ready') await host.upgrade.command('cancel')
    await pending?.catch(() => {})
    await Promise.all(pages.map(tab => tab.close()))
  }
})

test('a frozen editor cannot silently confirm the upgrade barrier', { timeout: 15000 }, async () => {
  const tab = await editor()
  const cdp = await context.newCDPSession(tab)
  try {
    await tab.getByText('Saved', { exact: true }).waitFor()
    // A lifecycle freeze can still dispatch socket events in Chromium.
    // Suspend JS itself and wait for a confirmed stop before requesting the pause.
    await cdp.send('Debugger.enable')
    const paused = new Promise<void>(resolve => cdp.once('Debugger.paused', () => resolve()))
    const probe = cdp.send('Runtime.evaluate', { expression: 'debugger' })
    await paused
    try {
      await assert.rejects(host.upgrade.command('freeze', 1200, 0), /Unconfirmed edits/)
      assert.equal(host.upgrade.phase, 'ready')
      assert.equal(host.upgrade.status.confirmed, undefined)
    } finally {
      await cdp.send('Debugger.resume')
      await probe
    }
  } finally {
    if (host.upgrade.phase !== 'ready') await host.upgrade.command('cancel')
    await tab.close()
  }
})

test('a new tab opened during maintenance automatically resumes its original project', async t => {
  const tab = await context.newPage()
  t.after(async () => {
    if (host.upgrade.phase !== 'ready') await host.upgrade.command('cancel')
    await tab.close()
  })
  await host.upgrade.command('freeze', 8000, 0)
  const response = await tab.goto(url)
  assert.equal(response?.status(), 503)
  await tab.getByRole('heading', { name: 'System upgrade in progress' }).waitFor()
  assert.equal(await tab.locator('.cm-content').count(), 0)
  await host.upgrade.command('cancel')
  await tab.locator('.cm-content').first().waitFor({ timeout: 16000 })
  assert.equal(tab.url(), url)
})

test('an interrupted edit survives closing the tab as a download only', async () => {
  const page = await editor()
  const marker = 'LOCALDRAFTNEVERSENT'
  await page.locator('.cm-content').first().click()
  await page.evaluate(() => { WebSocket.prototype.send = () => {} })
  await page.keyboard.insertText(marker)
  const stored = () => page.evaluate(async () => {
    const db = await new Promise<any>(resolve => {
      const req = (globalThis as any).indexedDB.open('coltex-pending-text')
      req.onsuccess = () => resolve(req.result)
    })
    const tx = db.transaction('copies')
    const req = tx.objectStore('copies').getAll()
    return await new Promise<boolean>(resolve => {
      tx.oncomplete = () => {
        db.close()
        resolve(req.result.some((copy: { text: string }) => copy.text.includes('LOCALDRAFTNEVERSENT')))
      }
    })
  })
  const deadline = Date.now() + 5000
  while (!await stored() && Date.now() < deadline) await page.waitForTimeout(50)
  assert.equal(await stored(), true)
  await page.close()
  const restored = await editor()
  try {
    await restored.getByText(/Unconfirmed edits in/).waitFor()
    assert.ok(!(await restored.locator('.cm-content').first().innerText()).includes(marker))
    const download = restored.waitForEvent('download')
    await button(restored, 'Download copy').click()
    assert.ok((await fs.readFile(await (await download).path(), 'utf8')).includes(marker))
  } finally { await restored.close() }
})

test('two editors reconnect with a large tracked paste and can undo an uncertain publication', async t => {
  const base = new URL(url).origin
  const [writer, reader] = await Promise.all([context.newPage(), context.newPage()])
  t.after(async () => { await Promise.all([writer.close(), reader.close()]) })
  const { id } = await (await writer.request.post(base + '/api/projects', { data: { name: 'Review reconnect' } })).json()
  const project = base + '/api/projects/' + id
  const original = 'original\n' + 'Text for a long document.\n'.repeat(4000)
  assert.ok((await writer.request.put(project + '/files/main.tex', {
    data: original, headers: { 'content-type': 'text/plain' },
  })).ok())
  assert.ok((await writer.request.put(project + '/review/track-changes', { data: { everyone: true, users: [] } })).ok())
  const { docId } = await (await writer.request.get(project + '/docs/resolve?path=main.tex')).json()
  const conn = await host.collab.hocuspocus.openDirectConnection(id + '/' + docId)
  t.after(() => conn.disconnect())
  const doc = conn.document!, text = doc.getText(TEXT_KEY)
  doc.transact(() => {
    for (let i = 0; i < 10000; i++) {
      const at = 12 + (i * 37) % 90000
      text.insert(at, 'x')
      text.delete(at, 1)
    }
  })
  await host.collab.flushProject(id)
  const editors = [writer, reader]
  const line = (page: Page, value: string) => page.locator('.cm-content .cm-line').filter({ hasText: value }).first()
  await Promise.all(editors.map(async page => {
    await page.goto(base + '/#/project/' + id)
    await line(page, 'original').waitFor()
  }))
  await line(writer, 'original').click()
  await writer.keyboard.press('Home')
  const input = 'Large tracked paste\n' + 'x'.repeat(63).concat('\n').repeat(1024)
  const started = performance.now()
  await writer.locator('.cm-content').first().evaluate((el, value) => {
    const view = el.ownerDocument.defaultView!
    const data = new view.DataTransfer()
    data.setData('text/plain', value)
    el.dispatchEvent(new view.ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, input)
  await line(reader, 'Large tracked paste').waitFor()
  t.diagnostic('64 KiB tracked paste visible to peer in ' + Math.round(performance.now() - started) + ' ms')
  await host.collab.flushProject(id)
  assert.equal((await host.store.readFile(id, 'main.tex')).toString(), input + original)
  await Promise.all(editors.map(async page => {
    await page.reload()
    await line(page, 'Large tracked paste').waitFor()
  }))
  let attempts = 0
  await writer.route(project + '/review/changes/accept', async route => {
    attempts++
    const response = await route.fetch()
    const { undoId } = await response.json()
    await route.fulfill({ status: 503, json: { error: 'Review outcome uncertain', reviewOutcome: 'uncertain', applied: true, undoId } })
  })
  await button(writer, 'Review').click()
  await writer.locator('[data-review-list] button[aria-label="Accept"]').first().click()
  const toast = writer.locator('[data-sonner-toast]').filter({ hasText: 'Review outcome uncertain' })
  await toast.getByRole('button', { name: 'Undo' }).click()
  await writer.locator('[data-review-list] button[aria-label="Reject"]').first().click()
  await line(reader, 'original').waitFor()
  assert.equal(attempts, 1)
  assert.equal(changesMap(doc).size, 0)
  assert.equal(text.toString(), original)
})
