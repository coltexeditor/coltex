// Full-stack compile-queue benchmark against an isolated Compose stack.
// It uses real HTTP, PostgreSQL, Valkey/BullMQ, the Compiler Worker, TeX Live,
// project sync, output files and (for mixed loads) real WebSocket collaboration.
//
// Start an isolated stack first (see compose-queue.yml and README.md), then:
//   node --env-file-if-exists=../../.env benchmarks/compile-queue.ts \
//     --base-url http://127.0.0.1:3791 --redis redis://127.0.0.1:6385 \
//     --data-dir /tmp/coltex-compile-bench --mode matrix --out /tmp/compile-matrix.json
//
// Use an isolated local stack and a separate synthetic data directory.
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import zlib from 'node:zlib'
import { Queue } from 'bullmq'
import { Redis } from 'ioredis'
import { HocuspocusProvider } from '@hocuspocus/provider'
import * as Y from 'yjs'
import { PAGE_QUEUE } from '@coltex/shared'
import { TEXT_KEY, applyTrackedEdits } from '@coltex/review'

const execFileAsync = promisify(execFile)
const args = process.argv.slice(2)
const flag = (name: string, fallback?: string) => {
  const prefix = `--${name}=`
  const inline = args.find(a => a.startsWith(prefix))
  if (inline !== undefined) return inline.slice(prefix.length)
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : fallback
}
const has = (name: string) => args.includes(`--${name}`)
const quick = has('quick')
const base = (flag('base-url', 'http://127.0.0.1:3791')!).replace(/\/+$/, '')
const redisUrl = flag('redis', 'redis://127.0.0.1:6385')!
const dataDir = path.resolve(flag('data-dir', '/tmp/coltex-compile-bench')!)
const mode = flag('mode', 'matrix')!
const scenario = Number(flag('scenario', '1'))
const durationSec = Number(flag('duration', '20'))
const outFile = flag('out')
const containers = flag('containers')?.split(',').filter(Boolean) ?? []
const clientsArg = flag('clients')
const editorsArg = flag('editors')
const projectsArg = flag('projects')
if (!/^http:\/\/(127\.0\.0\.1|localhost):(3791|38\d\d|39\d\d)$/.test(base)) {
  throw new Error('Use a separate loopback benchmark server on port 3791 or 3800-3999')
}
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const round = (n: number, digits = 2) => Math.round(n * 10 ** digits) / 10 ** digits
const pct = (xs: number[], q: number) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  return round(s[Math.min(s.length - 1, Math.max(0, Math.ceil(s.length * q) - 1))]!)
}
const stats = (xs: number[]) => ({ n: xs.length, p50: pct(xs, 0.5), p95: pct(xs, 0.95), p99: pct(xs, 0.99), max: pct(xs, 1), mean: xs.length ? round(xs.reduce((a, b) => a + b, 0) / xs.length) : null })

// ---- HTTP client with a tiny per-user cookie jar -------------------------
type CookieJar = Map<string, string>
type User = { id: string; email: string; name: string; jar: CookieJar; cookie: () => string }
function newJar(): CookieJar { return new Map() }
function absorb(res: Response, jar: CookieJar) {
  const list = (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie?.() ?? []
  const raw = res.headers.get('set-cookie')
  const all = list.length ? list : raw ? [raw] : []
  for (const header of all) {
    const first = header.split(';')[0]!
    const eq = first.indexOf('=')
    if (eq <= 0) continue
    const name = first.slice(0, eq)
    const value = first.slice(eq + 1)
    if (!value) jar.delete(name)
    else jar.set(name, value)
  }
}
const cookieOf = (jar: CookieJar) => [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
async function api(jar: CookieJar, method: string, pathname: string, opts: { json?: unknown; body?: string | Buffer; headers?: Record<string, string>; signal?: AbortSignal } = {}) {
  const headers: Record<string, string> = { origin: base, ...(opts.headers ?? {}) }
  if (jar.size) headers.cookie = cookieOf(jar)
  let body: string | Buffer | undefined
  if (opts.json !== undefined) {
    headers['content-type'] = 'application/json'
    body = JSON.stringify(opts.json)
  } else {
    body = opts.body
  }
  const res = await fetch(base + '/api' + pathname, { method, headers, body, signal: opts.signal })
  absorb(res, jar)
  return res
}
async function json<T = any>(jar: CookieJar, method: string, pathname: string, payload?: unknown): Promise<T> {
  const res = await api(jar, method, pathname, payload === undefined ? {} : { json: payload })
  const text = await res.text()
  if (!res.ok) throw new Error(`${method} ${pathname}: ${res.status} ${text.slice(0, 500)}`)
  try { return JSON.parse(text) as T } catch { return text as unknown as T }
}

// ---- Synthetic project generators -----------------------------------------
function makeText(bytes: number): string {
  let out = ''
  for (let i = 0; out.length < bytes; i++) out += `Line ${i} collaborative text with references, equations and 中文 ${i % 97}.\n`
  return out.slice(0, bytes)
}
function makeArticle(sections = 30, seed = 0) {
  let body = ''
  for (let i = 0; i < sections; i++) {
    body += `\\section{Section ${i + 1} of the synthetic paper}\\label{sec:${i + 1}}\n`
    for (let p = 0; p < 3; p++) {
      body += Array.from({ length: 8 }, (_, s) => `This is paragraph ${p + 1} in section ${i + 1}, sentence ${s + 1}, with \\emph{emphasis}, \\textbf{bold text}, and a citation-like reference to Section~\\ref{sec:${i + 1}}. The quick brown fox jumps over the lazy dog while the synthetic paper fills enough pages for a realistic compile workload. Seed ${seed}.`).join(' ') + '\n\n'
    }
  }
  return { 'main.tex': `\\documentclass[11pt]{article}\n\\usepackage[margin=1in]{geometry}\n\\usepackage{amsmath,amssymb}\n\\begin{document}\n\\title{A 40-page synthetic English paper}\\author{Benchmark}\\maketitle\n\\tableofcontents\n${body}\\end{document}\n` }
}
function makeChinese(sections = 40) {
  const para = '这是一个用于性能验证的中文排版样本段落，包含标点符号、数学公式 $\\alpha+\\beta=\\gamma$、以及若干引用和交叉引用。中文排版需要字体、断行、标点和字符处理，能够覆盖 XeLaTeX 与 ctex 宏包的典型工作负载。'
  let body = ''
  for (let i = 0; i < sections; i++) {
    body += `\\section{中文章节 ${i + 1}}\\label{sec:cn:${i + 1}}\n`
    for (let p = 0; p < 6; p++) body += `${para} 第 ${i + 1} 节第 ${p + 1} 段。\n\n`
  }
  return { 'main.tex': `\\documentclass[UTF8]{ctexart}\n\\usepackage{amsmath}\n\\begin{document}\n\\title{中文学术论文合成样本}\\author{Benchmark}\\maketitle\n\\tableofcontents\n${body}\\end{document}\n` }
}
function makeMath(sections = 30) {
  let body = ''
  for (let i = 0; i < sections; i++) {
    body += `\\section{Analysis ${i + 1}}\\label{sec:math:${i + 1}}\n`
    for (let e = 0; e < 8; e++) {
      body += `\\begin{equation}\\label{eq:${i}:${e}}\n\\int_0^1 \\frac{x^{${e + 2}} + y^2}{${e + 1} + x^2}\\,dx + \\sum_{k=1}^{${e + 5}} \\frac{1}{k^2} = \\frac{\\pi^2}{6} + \\alpha_{${i},${e}}\n\\end{equation}\n`
      body += `As shown in \\eqref{eq:${i}:${e}} and Section~\\ref{sec:math:${i + 1}}, let $\\Delta_{${i},${e}} = \\nabla \\cdot F$ and $\\lambda_{${i},${e}} \\in \\mathbb{R}$; the inequality follows from Cauchy--Schwarz and the triangle inequality.\n\n`
    }
  }
  return { 'main.tex': `\\documentclass{article}\n\\usepackage[margin=1in]{geometry}\n\\usepackage{amsmath,amssymb,amsthm,booktabs}\n\\begin{document}\n\\title{Equations and Cross References}\\author{Benchmark}\\maketitle\n\\tableofcontents\n${body}\\end{document}\n` }
}
function makeBibFiles(count = 60) {
  const entries: string[] = []
  for (let i = 0; i < count; i++) {
    entries.push(`@article{ref${i},\n  author = {Author ${i} and Coauthor ${i}},\n  title = {Synthetic Reference ${i} for Compilation Benchmarks},\n  journal = {Journal of Synthetic Results},\n  volume = {${i + 1}},\n  number = {${(i % 7) + 1}},\n  pages = {${i + 1}--${i + 12}},\n  year = {${2000 + (i % 25)}},\n  publisher = {Bench Press}\n}`)
  }
  return entries.join('\n\n') + '\n'
}
function makeBibTeX() {
  const cites = Array.from({ length: 45 }, (_, i) => `\\cite{ref${i}}`).join(', ')
  return {
    'main.tex': `\\documentclass{article}\n\\usepackage[margin=1in]{geometry}\n\\begin{document}\n\\title{BibTeX synthetic paper}\\author{Benchmark}\\maketitle\n\\section{References}\nA large bibliography is cited here: ${cites}.\n\\bibliographystyle{plain}\n\\bibliography{refs}\n\\end{document}\n`,
    'refs.bib': makeBibFiles(60),
  }
}
function makeBiber() {
  const cites = Array.from({ length: 45 }, (_, i) => `\\cite{ref${i}}`).join(', ')
  return {
    'main.tex': `\\documentclass{article}\n\\usepackage[margin=1in]{geometry}\n\\usepackage[backend=biber,style=numeric]{biblatex}\n\\addbibresource{refs.bib}\n\\begin{document}\n\\title{Biber synthetic paper}\\author{Benchmark}\\maketitle\n\\section{References}\nA large bibliography is cited here: ${cites}.\n\\printbibliography\n\\end{document}\n`,
    'refs.bib': makeBibFiles(60),
  }
}
const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
function makePng(width: number, height: number, seed = 1): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height)
  let s = seed >>> 0
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1)
    raw[row] = 0
    for (let x = 0; x < width; x++) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0
      raw[row + 1 + x * 3] = (s >>> 8) & 0xff
      raw[row + 1 + x * 3 + 1] = (s >>> 16) & 0xff
      raw[row + 1 + x * 3 + 2] = ((x * 255) / width) & 0xff
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 1 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}
function makeImages(): Record<string, Buffer | string> {
  const files: Record<string, Buffer | string> = {}
  const count = 12
  for (let i = 0; i < count; i++) files[`img/fig${i}.png`] = makePng(360, 260, i + 1)
  let body = ''
  for (let i = 0; i < 30; i++) {
    body += `\\section{Figure section ${i + 1}}\nThe figure below shows synthetic image ${i % count}.\n\n\\begin{figure}[htbp]\\centering\n\\includegraphics[width=0.55\\linewidth]{img/fig${i % count}.png}\n\\caption{Figure ${i + 1}}\\label{fig:${i + 1}}\n\\end{figure}\n\n`
    body += Array.from({ length: 6 }, () => 'The image-heavy synthetic paper has text between figures to ensure realistic page breaks and paragraph shaping.').join(' ') + '\n\n'
  }
  files['main.tex'] = `\\documentclass{article}\n\\usepackage[margin=1in]{geometry}\n\\usepackage{graphicx}\n\\begin{document}\n\\title{Image-heavy synthetic paper}\\author{Benchmark}\\maketitle\n${body}\\end{document}\n`
  return files
}
function makeTikz(): Record<string, Buffer | string> {
  const body = String.raw`\documentclass{article}
\usepackage[margin=1in]{geometry}
\usepackage{tikz}
\begin{document}
\title{TikZ computation-heavy synthetic paper}\author{Benchmark}\maketitle
\section{TikZ grid}
\begin{tikzpicture}[scale=0.32]
\foreach \x in {0,...,28} {
  \foreach \y in {0,...,24} {
    \pgfmathsetmacro{\shade}{mod(\x*7+\y*11,100)}
    \fill[blue!\shade!red] (\x,\y) circle (0.35);
    \draw[gray!40] (\x,\y) -- ({\x+0.5},{\y+0.5});
  }
}
\draw[thick] (0,0) sin (3,4) cos (6,0) sin (9,-4) cos (12,0) sin (15,4) cos (18,0);
\end{tikzpicture}
\section{Path samples}
\begin{tikzpicture}[scale=0.7]
\foreach \k in {1,...,25} {
  \draw[domain=0:6.28,samples=80,smooth,variable=\x,blue!\k!red] plot ({\x}, {sin(\k*\x)/(\k*0.5)});
}
\end{tikzpicture}
\end{document}
`
  return { 'main.tex': body }
}
function makeMany(): Record<string, Buffer | string> {
  const files: Record<string, Buffer | string> = {}
  const inputs: string[] = []
  for (let i = 0; i < 400; i++) {
    const rel = `chapters/ch${i}.tex`
    files[rel] = `\\section{Chapter ${i}}\nSome text for chapter ${i} with $x_${i}^2$ and a reference to Section~\\ref{sec:${i}}.\n\\label{sec:${i}}\n`
    inputs.push(`\\input{${rel}}`)
  }
  for (let i = 0; i < 100; i++) files[`assets/img${i}.png`] = makePng(40, 30, i + 1)
  for (let i = 0; i < 500; i++) files[`resources/data${i}.txt`] = `resource ${i}\n`.repeat(4)
  files['main.tex'] = `\\documentclass{article}\n\\begin{document}\n${inputs.join('\n')}\n\\end{document}\n`
  return files
}

// ---- Stack helpers ---------------------------------------------------------
const ownerJar = newJar()
let owner!: User
async function setupOwner(): Promise<User> {
  const res = await api(ownerJar, 'POST', '/setup', { json: { name: 'Benchmark Owner', email: 'owner@compile.bench', password: 'Correct-horse-1' } })
  if (!res.ok) {
    const body = (await res.text()).slice(0, 300)
    const signIn = await api(ownerJar, 'POST', '/auth/sign-in/email', { json: { email: 'owner@compile.bench', password: 'Correct-horse-1' } })
    if (!signIn.ok) throw new Error(`setup failed (${res.status}): ${body}; sign-in failed (${signIn.status}) — use a fresh isolated stack`)
    await signIn.text()
  } else {
    await res.text()
  }
  const session = await json<{ user: { id: string } }>(ownerJar, 'GET', '/auth/get-session')
  return { id: session.user.id, email: 'owner@compile.bench', name: 'Benchmark Owner', jar: ownerJar, cookie: () => cookieOf(ownerJar) }
}
async function makeUser(name: string): Promise<User> {
  const email = `${name}@compile.bench`
  const invite = await json<{ token: string }>(ownerJar, 'POST', '/admin/invites', { email })
  const jar = newJar()
  const res = await api(jar, 'POST', `/invites/${invite.token}/accept`, { json: { name, email, password: 'Correct-horse-2' } })
  if (!res.ok) throw new Error(`accept invite failed: ${res.status} ${(await res.text()).slice(0, 300)}`)
  const session = await json<{ user: { id: string } }>(jar, 'GET', '/auth/get-session')
  return { id: session.user.id, email, name, jar, cookie: () => cookieOf(jar) }
}
async function chmodTree(root: string) {
  for (const entry of await fs.readdir(root, { withFileTypes: true })) {
    const full = path.join(root, entry.name)
    if (entry.isDirectory()) {
      await fs.chmod(full, 0o777)
      await chmodTree(full)
    } else {
      await fs.chmod(full, 0o666)
    }
  }
}
async function createProject(name: string, files: Record<string, Buffer | string>, user: User = owner!, engine = 'auto'): Promise<string> {
  const meta = await json<{ id: string }>(ownerJar, 'POST', '/projects', { name, engine })
  const root = path.join(dataDir, 'data', 'projects', meta.id)
  await fs.rm(root, { recursive: true, force: true })
  await fs.mkdir(root, { recursive: true, mode: 0o777 })
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel)
    await fs.mkdir(path.dirname(full), { recursive: true, mode: 0o777 })
    await fs.writeFile(full, content)
  }
  await chmodTree(root)
  await fs.chmod(root, 0o777)
  await api(ownerJar, 'PATCH', `/projects/${meta.id}`, { json: { rootFile: 'main.tex', autoRoot: false, engine } })
  // Docker Desktop's bind-mount visibility can lag a few milliseconds behind host writes.
  const expected = Object.keys(files).length
  const deadline = Date.now() + 5000
  while (true) {
    if (Date.now() >= deadline) throw new Error('Project fixture was not visible to server')
    const tree = await json<{ files: unknown[] }>(ownerJar, 'GET', `/projects/${meta.id}`)
    if (tree.files.length === expected) break
    await sleep(25)
  }
  if (user !== owner) await api(ownerJar, 'POST', `/projects/${meta.id}/members`, { json: { email: user.email, role: 'editor' } })
  return meta.id
}
async function writeSource(projectId: string, rel: string, content: string | Buffer) {
  const full = path.join(dataDir, 'data', 'projects', projectId, rel)
  await fs.mkdir(path.dirname(full), { recursive: true, mode: 0o777 })
  await fs.writeFile(full, content)
  await fs.chmod(full, 0o666)
}
async function readSource(projectId: string, rel: string): Promise<string> {
  return fs.readFile(path.join(dataDir, 'data', 'projects', projectId, rel), 'utf8')
}

// ---- BullMQ metadata -------------------------------------------------------
const redis = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 2 })

async function queueMeta(buildId: string) {
  const deadline = Date.now() + 2000
  while (Date.now() < deadline) {
    try {
      const entries = await redis.xrange('bull:compile:events', '-', '+')
      const events = entries.map(([id, flat]: [string, string[]]) => {
        const fields: Record<string, string> = {}
        for (let i = 0; i + 1 < flat.length; i += 2) fields[flat[i]!] = flat[i + 1]!
        return { id, event: fields.event ?? '', jobId: fields.jobId, returnvalue: fields.returnvalue }
      })
      for (let i = events.length - 1; i >= 0; i--) {
        const e = events[i]!
        if ((e.event !== 'completed' && e.event !== 'failed') || !e.returnvalue || !e.returnvalue.includes(buildId)) continue
        const jobId = e.jobId
        if (!jobId) continue
        let added = '', active = '', attempts = 0
        for (let j = 0; j < i; j++) {
          const x = events[j]!
          if (x.jobId !== jobId) continue
          if (x.event === 'added') added = x.id
          if (x.event === 'active') { active = x.id; attempts++ }
        }
        let result: any = e.returnvalue
        try { result = JSON.parse(result) } catch { /* keep string */ }
        const at = (id: string) => id ? Number(id.split('-')[0]) : null
        return {
          jobId, queuedAt: at(added), processedOn: at(active), finishedOn: at(e.id),
          attempts, result,
        }
      }
    } catch { /* retry */ }
    await sleep(15)
  }
  return undefined
}
// ---- Docker lightweight resource sampling ---------------------------------
async function docker(cmdArgs: string[]): Promise<string> {
  try { return (await execFileAsync('docker', cmdArgs, { timeout: 5000 })).stdout.trim() } catch { return '' }
}
async function cgroupSnapshot() {
  const out: Record<string, any> = {}
  for (const name of containers) {
    const mem = await docker(['exec', name, 'sh', '-c', 'cat /sys/fs/cgroup/memory.current /sys/fs/cgroup/memory.peak /sys/fs/cgroup/memory.events 2>/dev/null'])
    const cpus = await docker(['exec', name, 'sh', '-c', 'cat /sys/fs/cgroup/cpu.stat 2>/dev/null'])
    const [current, peak, ...events] = mem.split('\n')
    const parseEvents = Object.fromEntries(events.map(l => l.split(' ')).filter(p => p.length === 2).map(([k, v]) => [k, Number(v)]))
    const parseCpu = Object.fromEntries(cpus.split('\n').map(l => l.split(' ')).filter(p => p.length === 2).map(([k, v]) => [k, Number(v)]))
    out[name] = { memoryCurrentBytes: Number(current) || null, memoryPeakBytes: Number(peak) || null, memoryEvents: parseEvents, cpuUsec: parseCpu.usage_usec ?? null, nrThrottled: parseCpu.nr_throttled ?? null, throttledUsec: parseCpu.throttled_usec ?? null }
  }
  return out
}
async function dockerStats() {
  if (!containers.length) return []
  const out = await docker(['stats', '--no-stream', '--format', '{{json .}}', ...containers])
  return out.split('\n').filter(Boolean).map(line => { try { return JSON.parse(line) } catch { return null } }).filter(Boolean)
}

// ---- Compile requests ------------------------------------------------------
type CompileCall = { projectId: string; clean?: boolean; draft?: boolean; stopOnFirstError?: boolean; signal?: AbortSignal }
async function compile(call: CompileCall, user: User = owner!) {
  const sendEpoch = Date.now()
  const started = performance.now()
  const timeout = AbortSignal.timeout(120_000)
  const res = await api(user.jar, 'POST', `/projects/${call.projectId}/compile`, {
    json: { clean: call.clean ?? false, draft: call.draft ?? false, stopOnFirstError: call.stopOnFirstError ?? false },
    signal: call.signal ? AbortSignal.any([call.signal, timeout]) : timeout,
  })
  const text = await res.text()
  const elapsed = performance.now() - started
  let body: any = text
  try { body = JSON.parse(text) } catch { /* error */ }
  if (!res.ok) return { ok: false, status: res.status, error: text.slice(0, 500), elapsedMs: round(elapsed), projectId: call.projectId }
  const meta = await queueMeta(body.buildId)
  return {
    ok: true, projectId: call.projectId, buildId: body.buildId, status: body.status, elapsedMs: round(elapsed),
    durationMs: body.durationMs, outputFiles: body.outputFiles, diagnostics: body.diagnostics?.length ?? 0, message: body.message,
    queue: meta ? {
      jobId: meta.jobId, queuedAt: meta.queuedAt, processedOn: meta.processedOn, finishedOn: meta.finishedOn,
      prepareMs: meta.queuedAt === null ? null : round(meta.queuedAt - sendEpoch), queueWaitMs: meta.queuedAt === null || meta.processedOn === null ? null : round(meta.processedOn - meta.queuedAt),
      workerActiveMs: meta.finishedOn && meta.processedOn ? round(meta.finishedOn - meta.processedOn) : null,
      lockWaitApproxMs: meta.processedOn && meta.finishedOn ? round((meta.finishedOn - meta.processedOn) - (body.durationMs ?? 0)) : null,
      attempts: meta.attempts,
    } : null,
  }
}
async function downloadPdf(buildId: string, projectId: string): Promise<{ ok: boolean; status: number; bytes: number; pages: number | null; pageSource: string | null }> {
  const res = await api(ownerJar, 'GET', `/projects/${projectId}/builds/${buildId}/output.pdf`)
  const buf = Buffer.from(await res.arrayBuffer())
  if (!res.ok) return { ok: false, status: res.status, bytes: buf.length, pages: null, pageSource: null }
  let pages: number | null = null
  let pageSource: string | null = null
  const pdfContainer = flag('pdf-container') ?? containers[0]
  if (pdfContainer) {
    const info = await docker(['exec', pdfContainer, 'pdfinfo', `/data/outputs/${projectId}/${buildId}/output.pdf`])
    const match = /Pages:\s*(\d+)/.exec(info)
    if (match) { pages = Number(match[1]); pageSource = 'pdfinfo' }
  }
  if (pages === null) {
    const match = (buf.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length
    if (match) { pages = match; pageSource = 'regex' }
  }
  return { ok: true, status: res.status, bytes: buf.length, pages, pageSource }
}

// ---- Matrix suite ----------------------------------------------------------
async function runMatrix() {
  const out: Record<string, any> = {}
  const cgroupBefore = await cgroupSnapshot()
  const samples: Record<string, Record<string, Buffer | string>> = {
    article: makeArticle(), chinese: makeChinese(), math: makeMath(), bibtex: makeBibTeX(), biber: makeBiber(), images: makeImages(), tikz: makeTikz(), many: makeMany(),
  }
  const names = Object.keys(samples).filter(name => !quick || ['article', 'chinese', 'tikz', 'many'].includes(name))
  const projects: Record<string, string> = {}
  for (const name of names) {
    projects[name] = await createProject(`sample-${name}`, samples[name]!)
  }
  out.samples = {}
  for (const name of names) {
    const projectId = projects[name]!
    const cold = await compile({ projectId })
    const pdf = cold.ok ? await downloadPdf(cold.buildId, projectId) : null
    const nochange = await compile({ projectId })
    // Mutate one source file after both baseline compiles.
    if (name === 'chinese') await writeSource(projectId, 'main.tex', (await readSource(projectId, 'main.tex')).replace('\\end{document}', '\\section{修改章节} 新增内容用于增量编译。\n\\end{document}'))
    else if (name === 'bibtex' || name === 'biber') await writeSource(projectId, 'refs.bib', makeBibFiles(61))
    else if (name === 'images') await writeSource(projectId, 'img/fig0.png', makePng(360, 260, 999))
    else await writeSource(projectId, 'main.tex', (await readSource(projectId, 'main.tex')).replace(/\\end\{document\}/, '\\section{Incremental addition} Added one paragraph for incremental build.\n\\end{document}'))
    const incremental = await compile({ projectId })
    const clean = await compile({ projectId, clean: true })
    out.samples[name] = {
      projectId, files: Object.keys(samples[name]!).length,
      cold: { ...cold, pdf }, nochange: { ...nochange, pdf: undefined }, incremental, clean,
    }
    console.error(`matrix ${name}: cold=${cold.elapsedMs}ms nochange=${nochange.elapsedMs}ms inc=${incremental.elapsedMs}ms clean=${clean.elapsedMs}ms status=${cold.status}/${nochange.status}/${incremental.status}/${clean.status}`)
  }

  // Concurrent compile waves of distinct article copies: 1/2/5/10 projects.
  out.concurrent = {}
  const waveProjects: string[] = []
  for (let i = 0; i < 10; i++) waveProjects.push(await createProject(`wave-${i}`, makeArticle(20, i + 1)))
  // Warm every copy once so each measured wave is an incremental rebuild.
  await Promise.all(waveProjects.map(projectId => compile({ projectId })))
  for (const n of [1, 2, 5, 10]) {
    const selected = waveProjects.slice(0, n)
    await Promise.all(selected.map(async (id, i) => {
      const current = await readSource(id, 'main.tex')
      await writeSource(id, 'main.tex', current.replace(/\\end\{document\}/, `\\section{Wave ${n}-${i}} Incremental change for concurrency measurement.\n\\end{document}`))
    }))
    const started = performance.now()
    const calls = await Promise.all(selected.map(projectId => compile({ projectId })))
    const wall = performance.now() - started
    out.concurrent[n] = {
      wallMs: round(wall), completed: calls.filter(c => c.ok && c.status === 'success').length,
      firstFinishedMs: round(Math.min(...calls.map(c => c.elapsedMs))),
      lastFinishedMs: round(Math.max(...calls.map(c => c.elapsedMs))),
      latencies: calls.map(c => c.elapsedMs), calls,
      queueWaitMs: calls.map(c => c.queue?.queueWaitMs ?? null),
      lockWaitApproxMs: calls.map(c => c.queue?.lockWaitApproxMs ?? null),
    }
    console.error(`wave ${n}: wall=${round(wall)}ms first=${out.concurrent[n].firstFinishedMs} last=${out.concurrent[n].lastFinishedMs} ok=${out.concurrent[n].completed}`)
  }

  // Same project: several collaborators request the same automatic compile.
  const coalesceProject = await createProject('coalesce', makeArticle(12))
  await compile({ projectId: coalesceProject })
  await writeSource(coalesceProject, 'main.tex', (await readSource(coalesceProject, 'main.tex')).replace(/\\end\{document\}/, '\\section{Coalesce edit} Fresh content for coalescing.\n\\end{document}'))
  const coalesceCalls = await Promise.allSettled(Array.from({ length: 5 }, () => compile({ projectId: coalesceProject })))
  const coalesceOk = coalesceCalls.filter(c => c.status === 'fulfilled' && c.value.ok && c.value.status === 'success').map(c => (c as PromiseFulfilledResult<any>).value)
  out.coalesce = {
    requests: 5, returnedBuildIds: [...new Set(coalesceOk.map(c => c.buildId))], actualBuilds: new Set(coalesceOk.map(c => c.buildId)).size,
    latencies: coalesceOk.map(c => c.elapsedMs),
  }
  console.error(`coalesce: actualBuilds=${out.coalesce.actualBuilds} builds=${out.coalesce.returnedBuildIds.length}`)

  // Manual clean build next to an automatic build of the same project.
  const manualStart = performance.now()
  const [autoCall, manualCall] = await Promise.all([compile({ projectId: coalesceProject }), compile({ projectId: coalesceProject, clean: true })])
  out.manualAndAuto = { wallMs: round(performance.now() - manualStart), auto: autoCall, manual: manualCall }

  if (!quick) {
  // Failure then repair: queue must recover for the same and other projects.
  const badProject = await createProject('broken', { 'main.tex': '\\documentclass{article}\n\\begin{document}\n\\undefinedcommand{boom}\n\\end{document}\n' })
  const failure = await compile({ projectId: badProject })
  await writeSource(badProject, 'main.tex', '\\documentclass{article}\n\\begin{document}\nRecovered after a failed build.\n\\end{document}\n')
  const recovered = await compile({ projectId: badProject })
  out.failureRecovery = { failure: { ok: failure.ok, status: failure.status, elapsedMs: failure.elapsedMs }, recovered: { ok: recovered.ok, status: recovered.status, elapsedMs: recovered.elapsedMs } }

  // Client-side abort: the server continues its current build, and the next request recovers.
  const abortProject = await createProject('abort', makeArticle(18))
  const controller = new AbortController()
  const abortedPromise = compile({ projectId: abortProject, signal: controller.signal }).catch(e => ({ aborted: true, name: (e as Error).name }))
  setTimeout(() => controller.abort(), 50)
  const aborted = await abortedPromise
  const afterAbort = await compile({ projectId: abortProject })
  out.clientAbort = { aborted, afterAbort: { ok: afterAbort.ok, status: afterAbort.status, elapsedMs: afterAbort.elapsedMs } }

  // Word export next to a compile (same project lock).
  const convertProject = await createProject('word', makeArticle(15))
  const wordStart = performance.now()
  const [wordCompile, wordCall] = await Promise.all([
    compile({ projectId: convertProject }),
    (async () => {
      const wordStart = performance.now()
      const response = await api(ownerJar, 'POST', `/projects/${convertProject}/export/word`, { json: {} })
      const text = await response.text()
      let body: any = text; try { body = JSON.parse(text) } catch { /* ignore */ }
      let download: any = null
      if (response.ok && body.id) {
        const dl = await api(ownerJar, 'GET', `/projects/${convertProject}/export/word/${body.id}`)
        const data = Buffer.from(await dl.arrayBuffer())
        download = { ok: dl.ok, bytes: data.length, signature: data.subarray(0, 2).toString('ascii') }
      }
      return { ok: response.ok, status: response.status, elapsedMs: round(performance.now() - wordStart), body, download }
    })(),
  ])
  out.wordNextToCompile = { wallMs: round(performance.now() - wordStart), compile: { ok: wordCompile.ok, status: wordCompile.status, elapsedMs: wordCompile.elapsedMs, queue: wordCompile.queue, buildId: wordCompile.buildId }, word: wordCall }

  // Page render next to compile using the real page queue worker.
  const pageProject = await createProject('page', makeArticle(18))
  const pageBuild = await compile({ projectId: pageProject })
  await writeSource(pageProject, 'main.tex', (await readSource(pageProject, 'main.tex')).replace(/\\end\{document\}/, '\\section{Page concurrency edit} Changed before page render.\n\\end{document}'))
  const pageRedis = new Redis(redisUrl, { maxRetriesPerRequest: null })
  const pageQueue = new Queue(PAGE_QUEUE, { connection: pageRedis })
  const pageStart = performance.now()
  const [pageCompile, pageJob] = await Promise.all([
    compile({ projectId: pageProject }),
    (async () => {
      const job = await pageQueue.add('page', { projectId: pageProject, buildId: pageBuild.buildId, page: 1, dpi: 100, transfer: true }, { removeOnComplete: { count: 8 } })
      const deadline = Date.now() + 30_000
      while (Date.now() < deadline) {
        const fresh = await pageQueue.getJob(job.id!)
        const state = await pageQueue.getJobState(job.id!)
        if (state === 'completed') return { ok: true, elapsedMs: round(performance.now() - pageStart), state, result: fresh?.returnvalue }
        if (state === 'failed') return { ok: false, elapsedMs: round(performance.now() - pageStart), state, failedReason: fresh?.failedReason }
        await sleep(50)
      }
      return { ok: false, elapsedMs: round(performance.now() - pageStart), timeout: true }
    })(),
  ])
  await Promise.race([pageQueue.close().catch(() => {}), sleep(2000)])
  pageRedis.disconnect()
  out.pageNextToCompile = { wallMs: round(performance.now() - pageStart), compile: { ok: pageCompile.ok, status: pageCompile.status, elapsedMs: pageCompile.elapsedMs, queue: pageCompile.queue, buildId: pageCompile.buildId }, page: pageJob }
  }
  out.cgroup = { before: cgroupBefore, after: await cgroupSnapshot() }
  return out
}

// ---- Mixed collaborator + compile + review + snapshot load -----------------
async function connectProvider(resources: DisposableStack, cookie: string, projectId: string, docId: string) {
  const doc = new Y.Doc()
  const provider = new HocuspocusProvider({ url: base.replace(/^http/, 'ws') + '/api/collab', name: `${projectId}/${docId}`, document: doc, token: cookie })
  resources.defer(() => { provider.destroy(); doc.destroy() })
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('WebSocket sync timeout')), 15_000)
    provider.on('synced', () => { clearTimeout(timer); resolve() })
    provider.on('authenticationFailed', () => { clearTimeout(timer); reject(new Error('WebSocket authentication failed')) })
  })
  return { doc, provider, text: doc.getText(TEXT_KEY), index: 0 }
}
async function resolveDoc(projectId: string, file: string): Promise<string> {
  return (await json<{ docId: string }>(ownerJar, 'GET', `/projects/${projectId}/docs/resolve?path=${encodeURIComponent(file)}`)).docId
}
async function runMixed() {
  using resources = new DisposableStack()
  const clientCount = Number(clientsArg ?? (scenario === 1 ? 10 : 20))
  const editorCount = Number(editorsArg ?? (scenario === 1 ? 2 : 4))
  const compileProjectCount = Number(projectsArg ?? (scenario === 2 ? 2 : scenario === 3 ? 5 : 1))
  const interval = Number(flag('edit-interval', '400'))
  const saveTimeout = Number(flag('save-timeout', '15000'))
  if (![durationSec, clientCount, editorCount, compileProjectCount, interval, saveTimeout].every(n => Number.isSafeInteger(n) && n > 0)
    || editorCount >= clientCount) throw new Error('Need positive integer load settings and at least one additional client for the reviewer')
  const projectTemplates: Record<string, Record<string, Buffer | string>> = {
    article: makeArticle(30), math: makeMath(20), chinese: makeChinese(20), bibtex: makeBibTeX(), biber: makeBiber(), tikz: makeTikz(),
  }
  const compileNames = ['article', 'math', 'chinese', 'tikz', 'bibtex']
  const compileProjects: string[] = []
  const collabFile = 'notes.tex'
  for (let i = 0; i < compileProjectCount; i++) {
    const name = compileNames[i % compileNames.length]!
    const files = { ...projectTemplates[name]! }
    files['main.tex'] = String(files['main.tex']).replace('\\end{document}', '\\input{notes.tex}\n\\end{document}')
    files[collabFile] = i === 0 ? '% ' + makeText(100 * 1024).replaceAll('\n', '\n% ') + '\n' : 'Initial notes.\n'
    compileProjects.push(await createProject('mixed-' + i + '-' + name, files))
  }
  const collabProject = compileProjects[0]!
  const docId = await resolveDoc(collabProject, collabFile)
  const reviewer = await makeUser('reviewer' + Date.now())
  const writers = [owner]
  while (writers.length < editorCount) writers.push(await makeUser('writer' + writers.length + Date.now()))
  for (const user of [reviewer, ...writers.slice(1)]) {
    const member = await api(ownerJar, 'POST', '/projects/' + collabProject + '/members', { json: { email: user.email, role: user === reviewer ? 'reviewer' : 'editor' } })
    if (!member.ok) throw new Error('Adding benchmark member failed: ' + await member.text())
  }
  const states: Array<{ user: User; provider: HocuspocusProvider; doc: Y.Doc; text: Y.Text; index: number; reviewer: boolean }> = []
  await Promise.all(Array.from({ length: clientCount }, async (_, i) => {
    const isReviewer = i === editorCount
    const user = isReviewer ? reviewer : writers[i] ?? owner
    const p = await connectProvider(resources, user.cookie(), collabProject, docId)
    states.push({ user, ...p, index: i, reviewer: isReviewer })
  }))
  states.sort((a, b) => a.index - b.index)
  const reviewerState = states.find(s => s.reviewer)!
  const active = states.slice(0, editorCount)
  // Track each token from the writer until every other client has observed it.
  const tokenSamples: number[] = []
  const pendingTokens = new Map<string, { sender: number; sentAt: number; seen: Set<number>; expected: number; resolved: boolean }>()
  for (const s of states) {
    s.text.observe(event => {
      for (const op of event.delta) {
        if (typeof op.insert !== 'string') continue
        for (const match of op.insert.matchAll(/BenchT(\d+)X/g)) {
          const item = pendingTokens.get(match[0])
          if (!item || item.sender === s.index || item.seen.has(s.index)) continue
          item.seen.add(s.index)
          if (!item.resolved && item.seen.size >= item.expected) { item.resolved = true; tokenSamples.push(performance.now() - item.sentAt) }
        }
      }
    })
  }
  // A single disk observer samples all outstanding saves without stalling writers.
  const saves = new Map<string, number>()
  const autosaveSamples: number[] = []
  const timedOut: string[] = []
  let readErrors = 0
  let writing = true
  const observeSaves = async () => {
    while (writing || saves.size) {
      if (saves.size) {
        let disk = ''
        try { disk = await readSource(collabProject, collabFile) } catch { readErrors++ }
        const now = performance.now()
        for (const [token, start] of saves) {
          if (now - start >= saveTimeout) timedOut.push(token)
          else if (disk.includes(token)) autosaveSamples.push(now - start)
          else continue
          saves.delete(token)
        }
      }
      await sleep(50)
    }
  }
  let tokenSeq = 0
  const delays = monitorEventLoopDelay({ resolution: 10 }); delays.enable()
  const rss: number[] = []
  const rssTimer = setInterval(() => rss.push(process.memoryUsage().rss), 500)
  let stopAt = 0
  resources.defer(() => {
    stopAt = 0
    writing = false
    saves.clear()
    delays.disable()
    clearInterval(rssTimer)
  })
  const memBefore = await cgroupSnapshot()
  stopAt = Date.now() + durationSec * 1000
  const activity = { edits: 0, reviewerSuggestions: 0, autonomousCompiles: 0, reviewRequests: 0, reviewErrors: 0, snapshots: 0, snapshotErrors: 0, compileCalls: 0 }
  const compileResults: any[] = []
  const compileLatencies: number[] = []
  const editsByWriter = active.map(() => 0)
  const writeJob = async (s: typeof states[number], index: number) => {
    await sleep(index * interval / active.length)
    while (Date.now() < stopAt) {
      const token = 'BenchT' + tokenSeq++ + 'X'
      const sentAt = performance.now()
      pendingTokens.set(token, { sender: s.index, sentAt, seen: new Set<number>(), expected: states.length - 1, resolved: false })
      s.doc.transact(() => s.text.insert(s.text.length, ' ' + token))
      editsByWriter[index]!++
      if (++activity.edits % 15 === 0) saves.set(token, sentAt)
      await sleep(interval)
    }
  }
  const reviewerJob = async () => {
    let n = 0
    while (Date.now() < stopAt) {
      const rec = `\nrev${n++} tracked reviewer suggestion text.`
      const at = reviewerState.text.length
      applyTrackedEdits(reviewerState.doc, [{ fromA: at, toA: at, insert: rec }], reviewer.id, Date.now())
      activity.reviewerSuggestions++
      await sleep(700)
    }
  }
  const reviewJob = async () => {
    while (Date.now() < stopAt) {
      const t = performance.now()
      const res = await api(ownerJar, 'GET', `/projects/${collabProject}/review`)
      await res.text()
      activity.reviewRequests++
      if (!res.ok) activity.reviewErrors++
      await sleep(Math.max(200, 1000 - (performance.now() - t)))
    }
  }
  const snapshotJob = async () => {
    while (Date.now() < stopAt) {
      await sleep(Math.min(20_000, stopAt - Date.now()))
      if (Date.now() >= stopAt) break
      const res = await api(ownerJar, 'POST', `/projects/${compileProjects[0]}/history/commit`, { json: { message: 'bench snapshot' } })
      await res.text()
      activity.snapshots++
      if (!res.ok) activity.snapshotErrors++
    }
  }
  const compileJob = async () => {
    let wave = 0
    while (Date.now() < stopAt) {
      // Require TeX to prove it processed the new input on every wave.
      const marker = 'ColTexWave' + (++wave) + 'End'
      const line = '\\typeout{' + marker + '}\n'
      active[0]!.text.insert(0, line)
      const deadline = Date.now() + 5000
      while (!reviewerState.text.toString().includes(marker) && Date.now() < deadline) await sleep(10)
      const res = await Promise.all(compileProjects.map(async projectId => {
        if (projectId !== collabProject) await writeSource(projectId, collabFile, line + 'Revision ' + wave + '.\n')
        const result = await compile({ projectId })
        let verified = false
        if (result.ok && result.status === 'success') {
          const log = await api(ownerJar, 'GET', '/projects/' + projectId + '/builds/' + result.buildId + '/output.log')
          verified = log.ok && (await log.text()).includes(marker)
        }
        return { ...result, marker, verified }
      }).map(job => job.catch(error => ({ ok: false, verified: false, error: String(error) }))))
      activity.compileCalls += res.length
      activity.autonomousCompiles += res.filter(r => r.verified).length
      compileResults.push(...res)
      for (const r of res) if (typeof (r as any).elapsedMs === 'number') compileLatencies.push((r as any).elapsedMs)
      // Keep enough gap for normal auto-compile interval without making short tests empty.
      await sleep(Math.max(0, Math.min(12000, stopAt - Date.now())))
    }
  }
  const statsJob = async () => {
    const snapshots: any[] = []
    const serverProcess: any[] = []
    while (Date.now() < stopAt) {
      const at = Date.now()
      snapshots.push({ at, stats: await dockerStats() })
      try {
        const res = await api(ownerJar, 'GET', '/admin/stats')
        const body = await res.json() as any
        if (res.ok && body.process) serverProcess.push({ at, ...body.process })
      } catch { /* monitoring is optional */ }
      await sleep(2000)
    }
    return { snapshots, serverProcess }
  }
  const savesJob = observeSaves()
  const writersJob = Promise.all(active.map(writeJob)).finally(() => { writing = false })
  const work = [writersJob, savesJob, reviewerJob(), reviewJob(), snapshotJob(), compileJob()]
  const statsPromise = statsJob()
  await Promise.all(work)
  delays.disable()
  clearInterval(rssTimer)
  const { snapshots: statsSnapshots, serverProcess } = await statsPromise
  const memAfter = await cgroupSnapshot()
  const mismatches: string[] = []
  const timeoutAt = Date.now() + 15000
  while (Date.now() < timeoutAt) {
    const disk = await readSource(collabProject, collabFile)
    if (states.every(s => s.text.toString() === disk) && tokenSamples.length === activity.edits) break
    await sleep(100)
  }
  const expected = active[0]!.text.toString()
  const missingTokens = [...pendingTokens.keys()].filter(token => !expected.includes(token))
  if (missingTokens.length) mismatches.push('missing saved edits: ' + missingTokens.length)
  if (states.some(s => s.text.toString() !== expected)) mismatches.push('clients disagree')
  if (await readSource(collabProject, collabFile) !== expected) mismatches.push('disk differs')
  const missingSuggestions = activity.reviewerSuggestions - (expected.match(/rev[0-9]+ tracked reviewer suggestion text\./g)?.length ?? 0)
  if (missingSuggestions) mismatches.push('missing reviewer suggestions: ' + missingSuggestions)
  return {
    config: { scenario, durationSec, clients: clientCount, editors: editorCount, compileProjects: compileProjectCount, interval },
    editsByWriter,
    activity,
    websocket: { samples: tokenSamples.length, ...stats(tokenSamples) },
    autosave: { expected: Math.floor(activity.edits / 15), samples: autosaveSamples.length, timeoutMs: saveTimeout,
      timedOut, readErrors, over5s: autosaveSamples.filter(ms => ms > 5000).length,
      observedMs: stats(autosaveSamples), pollIntervalMs: 50 },
    review: { requests: activity.reviewRequests, errors: activity.reviewErrors, reviewerSuggestions: activity.reviewerSuggestions },
    compile: { calls: activity.compileCalls, successes: activity.autonomousCompiles, latencyMs: stats(compileLatencies), results: compileResults },
    mismatches,
    unresolvedTokens: [...pendingTokens.values()].filter(p => !p.resolved).length,
    clientEventLoopDelayMs: { p95: round(delays.percentile(95) / 1e6), max: round(delays.max / 1e6) },
    clientRssPeakMB: round(Math.max(...rss, process.memoryUsage().rss) / 1024 / 1024),
    cgroup: { before: memBefore, after: memAfter },
    dockerStats: statsSnapshots,
    serverProcess,
  }
}

async function runTimeout() {
  const project = await createProject('timeout-project', { 'main.tex': '\\documentclass{article}\n\\begin{document}\n\\loop\\iftrue\\repeat\n\n\\end{document}\n' })
  const timeout = await compile({ projectId: project })
  await writeSource(project, 'main.tex', '\\documentclass{article}\n\\begin{document}\nRecovered after timeout.\n\\end{document}\n')
  const recovered = await compile({ projectId: project })
  return { timeout, recovered }
}

async function runSnapshotImpact() {
  using resources = new DisposableStack()
  const projectId = await createProject('snapshot-impact', { 'main.tex': `\\documentclass{article}\n\\begin{document}\n${'Snapshot impact text line. '.repeat(3000)}\n\\end{document}\n` })
  // Add 100 x 2 MiB binary resources directly to the isolated data directory (setup is synthetic).
  const root = path.join(dataDir, 'data', 'projects', projectId)
  await fs.mkdir(path.join(root, 'assets'), { recursive: true, mode: 0o777 })
  const bytes = (await fs.stat(path.join(root, 'main.tex'))).size + 100 * 2 * 1024 * 1024
  for (let i = 0; i < 100; i++) {
    const full = path.join(root, 'assets', `blob${String(i).padStart(3, '0')}.bin`)
    await fs.writeFile(full, randomBytes(2 * 1024 * 1024))
    await fs.chmod(full, 0o666)
  }
  const deadline = Date.now() + 5000
  while (true) {
    if (Date.now() >= deadline) throw new Error('Project fixture was not visible to server')
    const tree = await json<{ files: unknown[] }>(ownerJar, 'GET', `/projects/${projectId}`)
    if (tree.files.length === 101) break
    await sleep(25)
  }
  const docId = await resolveDoc(projectId, 'main.tex')
  const states: Array<{ provider: HocuspocusProvider; doc: Y.Doc; text: Y.Text; index: number }> = []
  await Promise.all(Array.from({ length: 4 }, async (_, i) => {
    const p = await connectProvider(resources, owner!.cookie(), projectId, docId)
    states.push({ ...p, index: i })
  }))
  const pending = new Map<string, { sender: number; sentAt: number; seen: Set<number>; expected: number; resolved: boolean }>()
  const samples: Array<{ at: number; ms: number }> = []
  for (const s of states) {
    s.text.observe(event => {
      for (const op of event.delta) {
        if (typeof op.insert !== 'string') continue
        for (const match of op.insert.matchAll(/⟦t(\d+)⟧/g)) {
          const item = pending.get(match[0])
          if (!item || item.sender === s.index || item.seen.has(s.index)) continue
          item.seen.add(s.index)
          if (!item.resolved && item.seen.size >= item.expected) { item.resolved = true; samples.push({ at: performance.now(), ms: performance.now() - item.sentAt }) }
        }
      }
    })
  }
  let seq = 0
  let writing = true
  let sampling = true
  resources.defer(() => { writing = false; sampling = false })
  const writer = (async () => {
    while (writing) {
      const s = states[seq % states.length]!
      const token = `⟦t${seq++}⟧`
      pending.set(token, { sender: s.index, sentAt: performance.now(), seen: new Set(), expected: states.length - 1, resolved: false })
      s.doc.transact(() => s.text.insert(s.text.length, `\n% ${token}`))
      await sleep(35)
    }
  })()
  const baselineReviews: number[] = []
  const reviewStart = performance.now()
  while (performance.now() - reviewStart < 1500) {
    const t = performance.now()
    const res = await api(ownerJar, 'GET', `/projects/${projectId}/review`)
    await res.text()
    if (!res.ok) throw new Error('Baseline review failed')
    baselineReviews.push(performance.now() - t)
    await sleep(120)
  }
  const memBefore = await cgroupSnapshot()
  const duringReviews: number[] = []
  const snapStart = performance.now()
  const commit = api(ownerJar, 'POST', '/projects/' + projectId + '/history/commit', { json: { message: 'impact snapshot' } })
  const reviews = (async () => {
    while (sampling) {
      const start = performance.now()
      const res = await api(ownerJar, 'GET', '/projects/' + projectId + '/review')
      await res.text()
      if (!res.ok) throw new Error('Review during snapshot failed: ' + res.status)
      duringReviews.push(performance.now() - start)
      await sleep(120)
    }
  })()
  const [snapshot] = await Promise.all([commit.then(async response => {
    const body = await response.text()
    sampling = false
    return { response, body, end: performance.now() }
  }), reviews])
  const { response: commitRes, body: commitBody, end: snapEnd } = snapshot
  const snapshotMs = snapEnd - snapStart
  writing = false
  await writer
  await sleep(300)
  const memAfter = await cgroupSnapshot()
  const during = samples.filter(s => s.at >= snapStart && s.at <= snapEnd).map(s => s.ms)
  const outside = samples.filter(s => s.at < snapStart).map(s => s.ms)
  return {
    config: { clients: 4, files: 101, bytes, sizeMiB: round(bytes / 1024 / 1024) },
    snapshot: { ok: commitRes.ok, status: commitRes.status, elapsedMs: round(snapshotMs), body: commitBody.slice(0, 200) },
    websocket: { baseline: stats(outside), duringSnapshot: stats(during), unresolvedTokens: [...pending.values()].filter(p => !p.resolved).length },
    reviewApi: { baseline: stats(baselineReviews), duringSnapshot: stats(duringReviews) },
    cgroup: { before: memBefore, after: memAfter },
  }
}

// ---- Main ------------------------------------------------------------------
try {
  owner = await setupOwner()
  await redis.ping()
  let result: any
  if (mode === 'matrix') result = await runMatrix()
  else if (mode === 'mixed') result = await runMixed()
  else if (mode === 'timeout') result = await runTimeout()
  else if (mode === 'snapshot-impact') result = await runSnapshotImpact()
  else throw new Error(`Unknown mode ${mode}`)
  const ok = mode === 'mixed' ? !result.mismatches.length && !result.unresolvedTokens && !result.review.errors &&
    !result.activity.snapshotErrors && result.compile.calls > 0 && result.compile.calls === result.compile.successes &&
    !result.autosave.timedOut.length && !result.autosave.readErrors && result.autosave.samples === result.autosave.expected &&
    result.editsByWriter.every((n: number) => n > 0)
    : mode === 'snapshot-impact' ? result.snapshot.ok && !result.websocket.unresolvedTokens && result.reviewApi.duringSnapshot.n > 0
    : mode === 'timeout' ? result.timeout.status === 'timeout' && result.recovered.status === 'success'
    : Object.values(result.samples).every((s: any) =>
      [s.cold, s.nochange, s.incremental, s.clean].every(c => c.status === 'success') && s.cold.pdf?.ok && s.cold.pdf.bytes > 0) &&
      Object.entries(result.concurrent).every(([n, wave]: [string, any]) => wave.completed === Number(n)) &&
      // Requests arriving after the first build starts share a fresh follow-up build.
      result.coalesce.latencies.length === result.coalesce.requests && [1, 2].includes(result.coalesce.actualBuilds) &&
      result.manualAndAuto.auto.buildId !== result.manualAndAuto.manual.buildId &&
      result.manualAndAuto.auto.status === 'success' && result.manualAndAuto.manual.status === 'success' &&
      (quick || (result.failureRecovery.failure.status === 'failure' && result.failureRecovery.recovered.status === 'success' &&
        result.clientAbort.aborted.aborted === true && result.clientAbort.afterAbort.status === 'success' &&
        result.wordNextToCompile.compile.status === 'success' && result.wordNextToCompile.word.download?.signature === 'PK' &&
        result.pageNextToCompile.compile.status === 'success' && result.pageNextToCompile.page.ok))
  if (!ok) process.exitCode = 1
  const output = JSON.stringify({ base, dataDir, mode, ok, ...result }, null, 2)
  if (outFile) await fs.writeFile(outFile, output)
  console.log(JSON.stringify({ ok, mode, outFile: outFile ?? null, summary: mode === 'matrix' ? Object.keys(result.samples ?? {}) : result.config }))
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  redis.disconnect()
}
