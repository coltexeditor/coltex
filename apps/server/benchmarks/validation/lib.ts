import yazl from 'yazl'
// Shared helpers for isolated pre-release validation scripts.
// Everything here talks to a disposable validation stack on loopback and
// synthetic test data only. Never point it at the preview/production stack.
import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { HocuspocusProvider } from '@hocuspocus/provider'
import { Redis } from 'ioredis'
import pg from 'pg'
import * as Y from 'yjs'
import { applyTrackedEdits, relPos, TEXT_KEY } from '@coltex/review'

const execFileAsync = promisify(execFile)

export const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
export const round = (n: number, digits = 2) => Math.round(n * 10 ** digits) / 10 ** digits
export const pct = (xs: number[], q: number) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  return round(s[Math.min(s.length - 1, Math.max(0, Math.ceil(s.length * q) - 1))]!)
}
export const stats = (xs: number[]) => {
  const sorted = [...xs].sort((a, b) => a - b)
  const at = (q: number) => sorted.length ? round(sorted[Math.ceil(q * sorted.length) - 1]!) : null
  return {
    n: xs.length,
    p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1),
    mean: xs.length ? round(xs.reduce((a, b) => a + b, 0) / xs.length, 2) : null,
  }
}

export function parseFlags(argv = process.argv.slice(2)) {
  const flags: Record<string, string | undefined> = {}
  const positional: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=')
      if (eq > 0) flags[arg.slice(2, eq)] = arg.slice(eq + 1)
      else if (argv[i + 1] && !argv[i + 1]!.startsWith('--')) flags[arg.slice(2)] = argv[++i]
      else flags[arg.slice(2)] = 'true'
    } else positional.push(arg)
  }
  return { flags, positional }
}

export type ValEnv = {
  measureRequest?: (method: string, path: string, send: () => Promise<Response>) => Promise<Response>
  base: string
  project: string
  dataDir: string
  composeFile: string
  cgroupOverride: string
  pgUrl: string
  redisUrl: string
  pgPort: number
  httpPort: number
  valkeyPort: number
  postgresPassword: string
  valkeyPassword: string
}

export function valEnv(overrides: Partial<ValEnv> = {}): ValEnv {
  const httpPort = Number(overrides.httpPort ?? process.env.VAL_HTTP_PORT ?? 3792)
  const pgPort = Number(overrides.pgPort ?? process.env.VAL_POSTGRES_PORT ?? 5440)
  const valkeyPort = Number(overrides.valkeyPort ?? process.env.VAL_VALKEY_PORT ?? 6390)
  const postgresPassword = overrides.postgresPassword ?? process.env.POSTGRES_PASSWORD ?? 'coltex'
  const valkeyPassword = overrides.valkeyPassword ?? process.env.VALKEY_PASSWORD ?? 'valkey-validation-password'
  const base = (overrides.base ?? process.env.VAL_BASE_URL ?? `http://127.0.0.1:${httpPort}`).replace(/\/+$/, '')
  const project = overrides.project ?? process.env.VAL_PROJECT_NAME ?? 'coltex-validation'
  if (!/^coltex-(validation|storage-full|upgrade|lowcfg|soak)(-[a-z0-9-]+)?$/.test(project) ||
      ![`http://127.0.0.1:${httpPort}`, `http://localhost:${httpPort}`].includes(base) ||
      ![httpPort, pgPort, valkeyPort].every(port => Number.isSafeInteger(port) && port > 1024 && port <= 65535 && port !== 3690)) {
    throw new Error('Validation requires an isolated local project and matching loopback ports')
  }
  return {
    base, project,
    dataDir: path.resolve(overrides.dataDir ?? process.env.VAL_DATA_DIR ?? '/tmp/coltex-validation'),
    composeFile: overrides.composeFile ?? path.resolve(process.env.VAL_COMPOSE_FILE ?? 'apps/server/benchmarks/validation/compose-validation.yml'),
    cgroupOverride: overrides.cgroupOverride ?? path.resolve('apps/server/benchmarks/validation/compose-cgroup-parent.yml'),
    pgUrl: overrides.pgUrl ?? `postgres://coltex:${encodeURIComponent(postgresPassword)}@127.0.0.1:${pgPort}/coltex`,
    redisUrl: overrides.redisUrl ?? `redis://:${encodeURIComponent(valkeyPassword)}@127.0.0.1:${valkeyPort}`,
    pgPort,
    httpPort,
    valkeyPort,
    postgresPassword,
    valkeyPassword,
  }
}

export function containerName(env: ValEnv, service: 'server' | 'postgres' | 'valkey' | 'compiler') {
  return `${env.project}-${service}-1`
}

export async function inspectBudget(env: ValEnv, parent: string | null) {
  const names = (['server', 'postgres', 'valkey', 'compiler'] as const).map(s => containerName(env, s))
  const result = await docker(['inspect', '-f', 'group={{.HostConfig.CgroupParent}} {{.State.Running}} {{.RestartCount}} {{.Id}}', ...names])
  const rows = result.stdout.trim().split('\n').map(line => line.split(' '))
  if (rows.length !== names.length || rows.some(([group, up, restarts, id]) =>
    (parent !== null && group !== 'group=' + parent) || up !== 'true' || restarts !== '0' || !id)) throw new Error('Services restarted or outside shared budget')
  return rows.map(row => row[3]!).join('/')
}

export async function compose(env: ValEnv, args: string[], opts: { input?: string; timeout?: number; allowFailure?: boolean; env?: Record<string, string>; extraFiles?: string[] } = {}) {
  const files = ['-f', env.composeFile]
  const cgroupParent = opts.env?.VAL_CGROUP_PARENT ?? process.env.VAL_CGROUP_PARENT
  if (cgroupParent) files.push('-f', env.cgroupOverride)
  for (const f of opts.extraFiles ?? []) files.push('-f', f)
  const fullArgs = ['compose', '-p', env.project, ...files, ...args]
  const run = execFileAsync('docker', fullArgs, {
    cwd: process.cwd(),
    env: { ...process.env, VAL_PROJECT_NAME: env.project, VAL_DATA_DIR: env.dataDir, VAL_HTTP_PORT: String(env.httpPort), VAL_POSTGRES_PORT: String(env.pgPort), VAL_VALKEY_PORT: String(env.valkeyPort), ...(opts.env ?? {}) },
    timeout: opts.timeout ?? 120_000,
    maxBuffer: 16 * 1024 * 1024,
  })
  try {
    const r = await run
    return { code: 0, stdout: r.stdout, stderr: r.stderr }
  } catch (err) {
    const e = err as { code?: number; stdout?: string; stderr?: string; message?: string }
    if (opts.allowFailure) return { code: e.code ?? 1, stdout: e.stdout ?? '', stderr: e.stderr ?? e.message ?? '' }
    throw new Error(`docker compose ${args.join(' ')} failed: ${e.stderr || e.message}`)
  }
}

export async function docker(args: string[], opts: { allowFailure?: boolean; timeout?: number } = {}) {
  try {
    const r = await execFileAsync('docker', args, { timeout: opts.timeout ?? 30_000, maxBuffer: 8 * 1024 * 1024 })
    return { code: 0, stdout: r.stdout, stderr: r.stderr }
  } catch (err) {
    const e = err as { code?: number; stdout?: string; stderr?: string; message?: string }
    if (opts.allowFailure) return { code: e.code ?? 1, stdout: e.stdout ?? '', stderr: e.stderr ?? e.message ?? '' }
    throw new Error(`docker ${args.join(' ')} failed: ${e.stderr || e.message}`)
  }
}

export async function waitFor<T>(check: () => T | Promise<T>, what: string, opts: { timeoutMs?: number; intervalMs?: number } = {}): Promise<T> {
  const timeoutMs = opts.timeoutMs ?? 15_000
  const intervalMs = opts.intervalMs ?? 50
  const start = performance.now()
  let lastError: unknown
  while (performance.now() - start < timeoutMs) {
    try {
      const value = await check()
      if (value) return value
    } catch (err) {
      lastError = err
    }
    await sleep(intervalMs)
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${what}${lastError ? ` (last error: ${String(lastError)})` : ''}`)
}

export type CookieJar = Map<string, string>
export function newJar(): CookieJar {
  return new Map()
}
export function jarCookie(jar: CookieJar): string {
  return [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
}
export function absorbCookie(res: Response, jar: CookieJar) {
  const list = (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie?.() ?? []
  const raw = res.headers.get('set-cookie')
  const all = list.length ? list : raw ? [raw] : []
  for (const header of all) {
    const first = header.split(';')[0]!
    const eq = first.indexOf('=')
    if (eq <= 0) continue
    const name = first.slice(0, eq)
    const value = first.slice(eq + 1)
    if (value) jar.set(name, value)
    else jar.delete(name)
  }
}

export async function api(
  env: ValEnv,
  jar: CookieJar | undefined,
  method: string,
  pathname: string,
  opts: { json?: unknown; body?: string | Buffer; headers?: Record<string, string>; signal?: AbortSignal } = {},
) {
  const headers: Record<string, string> = { origin: env.base, ...(opts.headers ?? {}) }
  if (jar?.size) headers.cookie = jarCookie(jar)
  let body: string | Buffer | undefined
  if (opts.json !== undefined) {
    headers['content-type'] = 'application/json'
    body = JSON.stringify(opts.json)
  } else body = opts.body
  const send = () => fetch(env.base + '/api' + pathname, { method, headers, body, signal: opts.signal })
  const res = env.measureRequest ? await env.measureRequest(method, pathname, send) : await send()
  if (jar) absorbCookie(res, jar)
  return res
}

export async function json<T = any>(env: ValEnv, jar: CookieJar | undefined, method: string, pathname: string, payload?: unknown, opts: { signal?: AbortSignal } = {}): Promise<T> {
  const res = await api(env, jar, method, pathname, { ...(payload === undefined ? {} : { json: payload }), ...opts })
  const text = await res.text()
  if (!res.ok && env.measureRequest) throw new Error(`${method} failed with HTTP ${res.status}`)
  if (!res.ok) throw new Error(`${method} ${pathname}: ${res.status} ${text.slice(0, 500)}`)
  try {
    return JSON.parse(text) as T
  } catch {
    return text as unknown as T
  }
}

export async function waitHealthy(env: ValEnv, timeoutMs = 60_000) {
  await waitFor(async () => {
    try {
      const res = await fetch(env.base + '/api/health')
      return res.ok && (await res.json() as { ok?: boolean }).ok === true
    } catch {
      return false
    }
  }, 'server health', { timeoutMs, intervalMs: 250 })
}

export type User = { id: string; email: string; name: string; password: string; jar: CookieJar; cookie: () => string }

export async function signIn(env: ValEnv, email: string, password: string, opts: { retry429?: boolean } = {}): Promise<User> {
  const jar = newJar()
  let res: Response | undefined
  const retry = opts.retry429 ?? true
  for (let attempt = 0; attempt < 5; attempt++) {
    res = await api(env, jar, 'POST', '/auth/sign-in/email', { json: { email, password } })
    if (res.status !== 429 || !retry || attempt === 4) break
    await res.text().catch(() => {})
    // The production sign-in limiter is 3 attempts per 10 seconds per IP.
    await sleep(10_500)
  }
  if (!res || !res.ok) throw new Error(`sign-in ${email} failed: ${res?.status} ${res ? await res.text() : ''}`)
  const sess = await json<{ user: { id: string; name: string; email: string } }>(env, jar, 'GET', '/auth/get-session')
  return { id: sess.user.id, email, name: sess.user.name, password, jar, cookie: () => jarCookie(jar) }
}

export async function setupAdmin(env: ValEnv, email = 'admin@validation.test', password = 'Correct-horse-1'): Promise<User> {
  const setup = await (await fetch(env.base + '/api/setup')).json() as { needsSetup: boolean }
  if (!setup.needsSetup) return signIn(env, email, password)
  const jar = newJar()
  const res = await api(env, jar, 'POST', '/setup', { json: { name: 'Validation Admin', email, password } })
  if (!res.ok) throw new Error(`setup failed: ${res.status} ${await res.text()}`)
  const sess = await json<{ user: { id: string; name: string; email: string } }>(env, jar, 'GET', '/auth/get-session')
  return { id: sess.user.id, email, name: sess.user.name, password, jar, cookie: () => jarCookie(jar) }
}

export async function inviteUser(env: ValEnv, admin: User, email: string, password: string, opts: { name?: string; role?: 'user' | 'manager' } = {}): Promise<User> {
  const invite = await json<{ token: string; invite?: { id: string } }>(env, admin.jar, 'POST', '/admin/invites', { email, ...(opts.role ? { role: opts.role } : {}) })
  const jar = newJar()
  const res = await api(env, jar, 'POST', `/invites/${invite.token}/accept`, { json: { name: opts.name ?? email.split('@')[0]!, email, password } })
  if (!res.ok) throw new Error(`accept invite ${email} failed: ${res.status} ${await res.text()}`)
  const sess = await json<{ user: { id: string; name: string; email: string } }>(env, jar, 'GET', '/auth/get-session')
  return { id: sess.user.id, email, name: sess.user.name, password, jar, cookie: () => jarCookie(jar) }
}

export async function createProject(env: ValEnv, jar: CookieJar, name: string, files: Record<string, string | Buffer> = { 'main.tex': '\\documentclass{article}\n\\begin{document}\nValidation.\n\\end{document}\n' }): Promise<string> {
  const created = await json<{ id: string }>(env, jar, 'POST', '/projects', { name })
  for (const [filePath, content] of Object.entries(files)) await putFile(env, jar, created.id, filePath, content)
  return created.id
}

function encodedPath(filePath: string) {
  return filePath.split('/').map(encodeURIComponent).join('/')
}

export async function putFile(env: ValEnv, jar: CookieJar, projectId: string, filePath: string, content: string | Buffer, opts: { create?: boolean } = {}) {
  const isBuffer = Buffer.isBuffer(content)
  const res = await api(env, jar, 'PUT', `/projects/${projectId}/files/${encodedPath(filePath)}${opts.create ? '?create=true' : ''}`, {
    body: content,
    headers: { 'content-type': isBuffer ? 'application/octet-stream' : 'text/plain; charset=utf-8' },
  })
  if (!res.ok) throw new Error(`PUT ${filePath}: ${res.status} ${await res.text()}`)
}

export async function getFile(env: ValEnv, jar: CookieJar, projectId: string, filePath: string) {
  return api(env, jar, 'GET', `/projects/${projectId}/files/${encodedPath(filePath)}`)
}

export async function readSource(env: ValEnv, jar: CookieJar, projectId: string, filePath: string): Promise<string> {
  const res = await getFile(env, jar, projectId, filePath)
  if (!res.ok) throw new Error(`GET ${filePath}: ${res.status}`)
  return res.text()
}

export async function resolveDoc(env: ValEnv, jar: CookieJar, projectId: string, filePath: string): Promise<string> {
  return (await json<{ docId: string }>(env, jar, 'GET', `/projects/${projectId}/docs/resolve?path=${encodeURIComponent(filePath)}`)).docId
}

export async function addMember(env: ValEnv, owner: User, projectId: string, member: User, role: 'editor' | 'reviewer' | 'viewer') {
  const res = await api(env, owner.jar, 'POST', `/projects/${projectId}/members`, { json: { email: member.email, role } })
  if (!res.ok) throw new Error(`addMember ${member.email} ${role}: ${res.status} ${await res.text()}`)
}

export type CollabClient = {
  doc: Y.Doc
  provider: HocuspocusProvider
  text: Y.Text
  close: () => Promise<void>
  synced: () => boolean
  status: () => string
}

export async function connectCollab(env: ValEnv, cookie: string, projectId: string, docId: string, opts: { timeoutMs?: number; onClose?: (reason: string) => void } = {}): Promise<CollabClient> {
  const doc = new Y.Doc()
  let currentStatus = 'connecting'
  const provider = new HocuspocusProvider({
    url: env.base.replace(/^http/, 'ws') + '/api/collab',
    name: `${projectId}/${docId}`,
    document: doc,
    token: cookie,
    onClose: ({ event }) => opts.onClose?.(event.reason ?? ''),
  })
  provider.on('status', ({ status }: { status: string }) => { currentStatus = status })
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      provider.destroy()
      doc.destroy()
      reject(new Error('WebSocket sync timeout'))
    }, opts.timeoutMs ?? 15_000)
    const done = () => {
      clearTimeout(timer)
      resolve()
    }
    if (provider.isSynced) done()
    else provider.on('synced', done)
    provider.on('authenticationFailed', ({ reason }: { reason: string }) => {
      clearTimeout(timer)
      provider.destroy()
      doc.destroy()
      reject(new Error(`WebSocket authentication failed: ${reason}`))
    })
  })
  return {
    doc,
    provider,
    text: doc.getText(TEXT_KEY),
    synced: () => provider.isSynced,
    status: () => currentStatus,
    close: async () => {
      provider.destroy()
      doc.destroy()
    },
  }
}

export function makeText(bytes: number, prefix = 'Line'): string {
  let out = ''
  for (let i = 0; out.length < bytes; i++) out += `${prefix} ${i} synthetic text with equations, references and 中文 ${i % 97}.\n`
  return out.slice(0, bytes)
}

export function makeArticle(sections = 4, title = 'Validation article'): string {
  let body = ''
  for (let i = 0; i < sections; i++) {
    body += `\\section{Section ${i + 1}}\\label{sec:${i + 1}}\n`
    for (let p = 0; p < 2; p++) body += `Paragraph ${p + 1} of section ${i + 1}: synthetic text with $a^2 + b^2 = c^2$ and reference to Section~\\ref{sec:${i + 1}}.\n\n`
  }
  return `\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\n\\title{${title}}\\maketitle\n${body}\\end{document}\n`
}

export async function readDiskFile(env: ValEnv, projectId: string, filePath: string): Promise<Buffer> {
  return fs.readFile(path.join(env.dataDir, 'data', 'projects', projectId, filePath))
}

export async function diskExists(env: ValEnv, projectId: string, filePath: string): Promise<boolean> {
  return fs.access(path.join(env.dataDir, 'data', 'projects', projectId, filePath)).then(() => true, () => false)
}

export async function openPg(env: ValEnv, timeout?: number): Promise<pg.Client> {
  const client = new pg.Client({ connectionString: env.pgUrl, ...(timeout && { connectionTimeoutMillis: timeout, query_timeout: timeout }) })
  client.on('error', () => {})
  await client.connect()
  return client
}

export async function storedDocText(client: pg.Client, docId: string): Promise<string | null> {
  const res = await client.query<{ state: Buffer | null }>('select state from project_docs where id = $1', [docId])
  const state = res.rows[0]?.state
  if (!state) return null
  const doc = new Y.Doc()
  try {
    Y.applyUpdate(doc, state)
    return doc.getText(TEXT_KEY).toString()
  } finally {
    doc.destroy()
  }
}

export async function openRedis(env: ValEnv): Promise<Redis> {
  const redis = new Redis(env.redisUrl, { maxRetriesPerRequest: 1, lazyConnect: true })
  await redis.connect()
  return redis
}

export async function compile(env: ValEnv, jar: CookieJar, projectId: string, body: Record<string, unknown> = {}) {
  const started = performance.now()
  try {
    const res = await api(env, jar, 'POST', `/projects/${projectId}/compile`, { json: body, signal: AbortSignal.timeout(120_000) })
    const text = await res.text()
    let parsed: any = null
    try { parsed = JSON.parse(text) } catch { /* text */ }
    return { ok: res.ok, status: res.status, body: parsed ?? text, elapsedMs: round(performance.now() - started) }
  } catch (err) {
    return { ok: false, status: 0, error: String(err), elapsedMs: round(performance.now() - started) }
  }
}

/** The TeX marker is printed even when Biber fails before writing its log. */
export async function verifyCompile(
  env: ValEnv, jar: CookieJar, id: string, result: Awaited<ReturnType<typeof compile>>, marker: string, biberCitations = 0,
): Promise<boolean> {
  if (!result.ok || result.body?.status !== 'success' || !result.body.buildId) return false
  const read = async (name: string) => {
    const res = await api(env, jar, 'GET', `/projects/${id}/builds/${result.body.buildId}/${name}`, { signal: AbortSignal.timeout(30_000) })
    const text = await res.text()
    return res.ok ? text : ''
  }
  const log = await read('output.log')
  if (!log.includes(marker)) return false
  if (!biberCitations) return true
  const [blg, bbl] = await Promise.all([read('output.blg'), read('output.bbl')])
  if (!blg.includes('This is Biber') || /ERROR -|FATAL -/.test(blg)) return false
  for (let i = 0; i < biberCitations; i++) {
    if (!bbl.includes(`\\entry{ref${i}}`)) return false
  }
  return !/Empty bibliography|There were undefined references|Please \(re\)run Biber/.test(log)
}

export async function historyVersions(env: ValEnv, jar: CookieJar, projectId: string) {
  return json<{ versions: Array<{ id: string; kind: string; message: string }>; more: boolean }>(env, jar, 'GET', `/projects/${projectId}/history?limit=200`)
}

export async function commitHistory(env: ValEnv, jar: CookieJar, projectId: string, message: string) {
  return json<{ versionId: string; created: boolean }>(env, jar, 'POST', `/projects/${projectId}/history/commit`, { message })
}

export async function createCommentFromDoc(env: ValEnv, jar: CookieJar, projectId: string, docId: string, content: string, from = 0, to = 5, targetDoc?: Y.Doc) {
  const client = targetDoc ? undefined : await connectCollab(env, jarCookie(jar), projectId, docId)
  const doc = targetDoc ?? client!.doc
  try {
    const ytext = doc.getText(TEXT_KEY)
    return await json<{ id: string }>(env, jar, 'POST', `/projects/${projectId}/review/threads`, {
      docId,
      start: relPos(ytext, from, 0),
      end: relPos(ytext, Math.min(to, ytext.length), -1),
      content,
    })
  } finally {
    if (client) await client.close()
  }
}

export function applyReviewTrackedEdit(doc: Y.Doc, ytext: Y.Text, index: number, insert: string, userId: string) {
  applyTrackedEdits(doc, [{ fromA: index, toA: index, insert }], userId, Date.now())
}

export function makeZip(items: Array<{ name: string; data: Buffer | string }>): Promise<Buffer> {
  const zip = new yazl.ZipFile()
  for (const it of items) zip.addBuffer(Buffer.isBuffer(it.data) ? it.data : Buffer.from(it.data), it.name)
  zip.end()
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    zip.outputStream.on('data', (c: Buffer) => chunks.push(c))
    zip.outputStream.on('end', () => resolve(Buffer.concat(chunks)))
    zip.outputStream.on('error', reject)
  })
}
