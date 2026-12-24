// Disposable capacity validation. Distinguish a shared Docker cgroup from a
// dedicated Linux guest with a local or external load generator.
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import * as Y from 'yjs'
import yazl from 'yazl'
import { applyTrackedEdits, relPos, TEXT_KEY } from '@coltex/review'
import {
  addMember, api, compile, compose, connectCollab, containerName, inspectBudget, createCommentFromDoc, createProject, docker,
  getFile, inviteUser, json, openPg, storedDocText, openRedis, parseFlags, putFile, readSource, resolveDoc, round, setupAdmin, sleep, stats,
  valEnv, waitFor, waitHealthy,
} from './lib.ts'

const execFileAsync = promisify(execFile)
const { flags } = parseFlags()
const selected = (flags.profiles ?? 'A,B,C,D,E,F,G').split(',').filter(Boolean)
if (!selected.length || selected.some(id => !/^[A-G]$/.test(id))) throw new Error('Invalid validation profile')
const outFile = flags.out ?? '/tmp/coltex-validation-low-config.json'
const mixedSeconds = Number(flags['mixed-seconds'] ?? 1800)
if (!Number.isSafeInteger(mixedSeconds) || mixedSeconds < 10) throw new Error('Invalid duration')
const linuxHost = flags['linux-host'] === 'true'
if (linuxHost && (process.platform !== 'linux' || flags['vm-name'] || process.env.DOCKER_HOST ||
    process.env.DOCKER_CONTEXT || process.env.VAL_CGROUP_PARENT || !process.env.POSTGRES_PASSWORD || !process.env.VALKEY_PASSWORD)) {
  throw new Error('Dedicated Linux runs require local Docker and separate test credentials')
}
const vmName = linuxHost ? os.hostname() : flags['vm-name']
if (vmName && !linuxHost && (!/^lima-[a-z0-9-]+$/.test(vmName) || !process.env.DOCKER_HOST?.endsWith('/sock/docker.sock') || process.env.DOCKER_CONTEXT)) {
  throw new Error('Whole-machine validation requires a dedicated Lima Docker socket and VM name')
}
const PROJECT = 'coltex-lowcfg'
const DATA = '/tmp/coltex-lowcfg'
const PORT = 3797
const PGP = 5445
const VKP = 6395
const sliceTool = path.resolve('apps/server/benchmarks/validation/cgroup-slice.sh')
const report: any = {
  startedAt: new Date().toISOString(), host: { platform: process.platform, arch: process.arch },
  loadGenerator: linuxHost ? 'same Linux host' : 'outside test budget',
  scope: vmName ? 'Dedicated Linux VM, memory used = MemTotal minus MemAvailable, sampled peak includes OS and Docker' : 'Docker Desktop Linux VM; all four validation services share one cgroup v2 parent; preview stack is outside the test cgroup. Not a full-VM/OS boundary.',
  profiles: {}, checks: [], errors: [],
}
const check = (name: string, ok: boolean, detail: any = {}) => {
  report.checks.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${JSON.stringify(detail).slice(0, 900)}`)
}

type Profile = { id: string; cpus: number; memGiB: number; concurrency: number | null; repeats: number; timeout?: boolean; mixedSeconds?: number }
const PROFILES: Record<string, Profile> = {
  A: { id: 'A', cpus: 1, memGiB: 2, concurrency: 1, repeats: 2, timeout: true },
  B: { id: 'B', cpus: 2, memGiB: 2, concurrency: 1, repeats: 1 },
  C: { id: 'C', cpus: 2, memGiB: 4, concurrency: 1, repeats: 5, timeout: true },
  D: { id: 'D', cpus: 2, memGiB: 4, concurrency: 2, repeats: 5 },
  E: { id: 'E', cpus: 2, memGiB: 4, concurrency: null, repeats: 2 },
  F: { id: 'F', cpus: 4, memGiB: 4, concurrency: 2, repeats: 1 },
  G: { id: 'G', cpus: 4, memGiB: 8, concurrency: null, repeats: 1 },
}
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

function makeZip(items: Array<{ name: string; data: Buffer | string }>): Promise<Buffer> {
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
function article(marker = 'ARTICLE_OK', sections = 8): string {
  let body = ''
  for (let i = 0; i < sections; i++) {
    body += `\\section{Section ${i + 1}}\\label{sec:${i + 1}}\n`
    for (let p = 0; p < 3; p++) body += `Paragraph ${p + 1} in section ${i + 1} with $a^2+b^2=c^2$ and reference to Section~\\ref{sec:${i + 1}}. Synthetic article text for capacity validation.\n\n`
  }
  return `\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\n\\title{Capacity Paper}\\author{Validation}\\maketitle\n\\typeout{${marker}}\n${body}\\end{document}\n`
}
function chineseDoc(marker = 'CHINESE_OK'): string {
  let body = ''
  const para = '这是一个用于低配置部署测试的中文排版段落，包含数学公式 $\\alpha+\\beta=\\gamma$、标点和引用。'
  for (let i = 0; i < 6; i++) {
    body += `\\section{中文章节 ${i + 1}}\n`
    for (let p = 0; p < 4; p++) body += `${para} 第 ${i + 1} 节第 ${p + 1} 段。\n\n`
  }
  return `\\documentclass[UTF8]{ctexart}\n\\usepackage{amsmath}\n\\begin{document}\n\\title{中文容量样本}\\author{Validation}\\maketitle\n\\typeout{${marker}}\n${body}\\end{document}\n`
}
function mathDoc(marker = 'MATH_OK'): string {
  let body = ''
  for (let i = 0; i < 12; i++) {
    body += `\\section{Analysis ${i + 1}}\n\\begin{equation}\\int_0^1 \\frac{x^{${i + 2}}+y^2}{${i + 1}+x^2}\\,dx + \\sum_{k=1}^{${i + 5}}\\frac{1}{k^2}=\\frac{\\pi^2}{6}\\end{equation}\n`
    body += `As shown in Section~\\ref{sec:${i + 1}} and equation, let $\\Delta=\\nabla\\cdot F$; the inequality follows from Cauchy--Schwarz.\n\n`
  }
  return `\\documentclass{article}\n\\usepackage{amsmath,amssymb}\n\\begin{document}\n\\title{Math Sample}\\author{Validation}\\maketitle\n\\typeout{${marker}}\n${body}\\end{document}\n`
}
function tikzDoc(marker = 'TIKZ_OK'): string {
  let body = ''
  for (let k = 1; k <= 3; k++) {
    body += `\\begin{tikzpicture}[scale=0.8]\n\\draw[domain=0:6.28,samples=60,smooth,variable=\\x,blue!60!red] plot ({\\x},{sin(${k}*\\x)/(${k}*0.5)});\n\\draw[->] (0,0)--(6.5,0); \\draw[->](0,-1.2)--(0,1.2);\n\\end{tikzpicture}\n\n`
  }
  return `\\documentclass{article}\n\\usepackage{tikz}\n\\begin{document}\n\\typeout{${marker}}\n${body}\\end{document}\n`
}
function bibFiles(marker = 'BIB_OK', biber = false, count = 30) {
  const entries: string[] = []
  for (let i = 0; i < count; i++) entries.push(`@article{ref${i},\n  author={Author ${i} and Coauthor ${i}},\n  title={Synthetic Reference ${i}},\n  journal={Journal of Synthetic Results},\n  volume={${i + 1}}, pages={${i + 1}--${i + 8}}, year={${2000 + (i % 20)}}, publisher={Bench Press}\n}`)
  const cites = Array.from({ length: Math.min(20, count) }, (_, i) => `\\cite{ref${i}}`).join(', ')
  return {
    'main.tex': biber
      ? `\\documentclass{article}\n\\usepackage[backend=biber,style=numeric]{biblatex}\n\\addbibresource{refs.bib}\n\\begin{document}\n\\typeout{${marker}}\n\\section{References}\nCitations: ${cites}.\n\\printbibliography\n\\end{document}\n`
      : `\\documentclass{article}\n\\begin{document}\n\\typeout{${marker}}\n\\section{References}\nCitations: ${cites}.\n\\bibliographystyle{plain}\n\\bibliography{refs}\n\\end{document}\n`,
    'refs.bib': entries.join('\n\n') + '\n',
  }
}

async function sh(file: string, args: string[]) {
  return execFileAsync('bash', [file, ...args], { timeout: 30_000, maxBuffer: 4 * 1024 * 1024 })
}

// The load generator stays on the host. Take these counters from the guest kernel.
async function guestResources() {
  const result = await docker(['exec', 'coltex-lowcfg-cgroup-reader', 'cat', '/proc/meminfo', '/proc/vmstat', '/proc/stat', '/proc/loadavg'])
  const data = result.stdout
  const value = (label: string) => {
    const line = data.split('\n').find(s => s.startsWith(label + ' '))
    if (!line) throw new Error('Missing guest counter ' + label)
    return Number(line.trim().split(/\s+/)[1])
  }
  const total = value('MemTotal:') * 1024
  const swap = value('SwapTotal:') * 1024
  const used = total - value('MemAvailable:') * 1024
  const cores = data.match(/^cpu[0-9]+ /gm)?.length ?? 0
  const cpu = data.split('\n').find(line => line.startsWith('cpu '))!.trim().split(/\s+/).slice(1).map(Number)
  const processes = Number(data.trim().split('\n').at(-1)?.split(' ')[3]?.split('/')[1])
  return {
    cpuMax: String(cores * 100000) + ' 100000', pids: processes,
    memoryCurrent: used, memoryPeak: used, memoryMax: String(total),
    memoryEvents: { oom_kill: value('oom_kill') } as Record<string, number>,
    cpuUsec: cpu.slice(0, 8).reduce((n, t, i) => n + (i === 3 || i === 4 ? 0 : t), 0) * 10000,
    nrThrottled: 0, throttledUsec: 0,
    swapCurrent: swap - value('SwapFree:') * 1024, swapMax: String(swap),
  }
}

async function readSlice(slice: string) {
  if (vmName) return guestResources()
  const script = `for f in memory.current memory.peak memory.max memory.events cpu.max cpu.stat pids.current memory.swap.current memory.swap.max; do echo "===\$f"; cat /sys/fs/cgroup${slice}/\$f 2>/dev/null || true; done`
  const out = await docker(['exec', 'coltex-lowcfg-cgroup-reader', 'sh', '-c', script], { allowFailure: true, timeout: 10000 })
  const sections: Record<string, string> = {}
  let key = ''
  for (const line of out.stdout.split('\n')) {
    if (line.startsWith('===')) key = line.slice(3).trim()
    else if (key) sections[key] = (sections[key] ?? '') + line + '\n'
  }
  const events: Record<string, number> = {}
  for (const l of (sections['memory.events'] ?? '').trim().split('\n')) {
    const parts = l.trim().split(/\s+/)
    if (parts[0] && parts[1]) events[parts[0]] = Number(parts[1])
  }
  const cpuStat: Record<string, number> = {}
  for (const line of (sections['cpu.stat'] ?? '').split('\n')) {
    const [k, v] = line.trim().split(/\s+/)
    if (k && v) cpuStat[k] = Number(v)
  }
  return {
    cpuMax: sections['cpu.max']?.trim(), pids: Number(sections['pids.current']?.trim() || 0),
    memoryCurrent: Number(sections['memory.current']?.trim() || 0),
    memoryPeak: Number(sections['memory.peak']?.trim() || 0),
    memoryMax: sections['memory.max']?.trim() || '',
    memoryEvents: events,
    cpuUsec: cpuStat.usage_usec ?? 0,
    nrThrottled: cpuStat.nr_throttled ?? 0,
    throttledUsec: cpuStat.throttled_usec ?? 0,
    swapCurrent: Number(sections['memory.swap.current']?.trim() || 0),
    swapMax: sections['memory.swap.max']?.trim() || '',
  }
}

async function main() {
  if (vmName && (await docker(['info', '-f', '{{.Name}}'])).stdout.trim() !== vmName) {
    throw new Error('The selected Docker engine does not match the test VM')
  }
  await docker(['rm', '-f', 'coltex-lowcfg-cgroup-reader'], { allowFailure: true })
  await docker(['run', '-d', '--name', 'coltex-lowcfg-cgroup-reader', '--network=none', '--read-only', '--cgroupns=host', 'alpine', 'sleep', '86400'])
  for (const id of selected) {
    const profile = PROFILES[id]
    if (!profile) throw new Error(`Unknown profile ${id}`)
    const dataDir = vmName ? DATA + '-' + id + '-' + Date.now() : DATA
    const env = valEnv({ project: PROJECT, dataDir, httpPort: PORT, pgPort: PGP, valkeyPort: VKP })
    const slice = `/coltex-low-${id}`
    const memBytes = profile.memGiB * 1024 ** 3
    const composeEnv: Record<string, string> = {
      VAL_CGROUP_PARENT: vmName ? '' : slice,
      VAL_COMPILER_CPUS: String(profile.cpus),
      VAL_COMPILER_MEMORY: `${profile.memGiB}g`,
      VAL_COMPILE_CONCURRENCY: profile.concurrency === null ? '' : String(profile.concurrency),
      VAL_COMPILE_TIMEOUT: '15',
    }
    try {
      console.log(`\n===== PROFILE ${id}: ${profile.cpus} CPU / ${profile.memGiB} GiB / concurrency ${profile.concurrency ?? 'auto'} =====`)
      await compose(env, ['down', '-v', '--remove-orphans'], { allowFailure: true, env: composeEnv, timeout: 90_000 })
      if (linuxHost) {
        await fs.mkdir(dataDir, { mode: 0o700 })
        for (const part of ['data', 'data/projects', 'data/outputs']) {
          await fs.mkdir(path.join(dataDir, part), { mode: 0o770 })
          await fs.chown(path.join(dataDir, part), 1000, 1000)
        }
      } else if (vmName) {
        await docker(['run', '--rm', '--network=none', '-v', dataDir + ':/test', 'alpine',
          'sh', '-ec', 'mkdir -p /test/data/projects /test/data/outputs; chmod 777 /test/data /test/data/projects /test/data/outputs'])
      } else {
        await sh(sliceTool, ['destroy', slice]).catch(() => {})
        await fs.rm(DATA, { recursive: true, force: true })
        await fs.mkdir(path.join(DATA, 'data', 'projects'), { recursive: true })
        await fs.mkdir(path.join(DATA, 'data', 'outputs'), { recursive: true })
        for (const p of [DATA, path.join(DATA, 'data'), path.join(DATA, 'data', 'projects'), path.join(DATA, 'data', 'outputs')]) await fs.chmod(p, 0o777)
        await sh(sliceTool, ['create', slice, String(profile.cpus), String(memBytes)])
      }
      const coldStart = performance.now()
      await compose(env, ['up', '-d', '--no-build'], { env: composeEnv, timeout: 120_000 })
      await waitHealthy(env, 90_000)
      const coldStartMs = round(performance.now() - coldStart)
      await sleep(4000)
      const initialServices = await inspectBudget(env, vmName ? null : slice)
      const idle = await readSlice(slice)
      const memoryValid = vmName ? Number(idle.memoryMax) >= memBytes * 0.9 && Number(idle.memoryMax) <= memBytes : idle.memoryMax === String(memBytes)
      if (!memoryValid || idle.cpuMax !== String(profile.cpus * 100000) + ' 100000' || !idle.pids || idle.memoryEvents.oom_kill !== 0) throw new Error('Unexpected resource limits: ' + JSON.stringify(idle))
      let peakSwap = idle.swapCurrent
      const compilerLogs = await docker(['logs', containerName(env, 'compiler')], { allowFailure: true })
      const readyLine = compilerLogs.stdout.split('\n').find(l => l.includes('[compiler] ready')) ?? compilerLogs.stderr.split('\n').find(l => l.includes('[compiler] ready')) ?? ''
      const serverInfo = await docker(['exec', containerName(env, 'server'), 'sh', '-c', 'cat /proc/self/cgroup; cat /sys/fs/cgroup/cpu.max; cat /sys/fs/cgroup/memory.max'], { allowFailure: true })
      const srvMax = serverInfo.stdout // diagnostic only
      const admin = await setupAdmin(env)
      const runId = Date.now()
      const owner = await inviteUser(env, admin, `low-owner+${runId}@validation.test`, 'Correct-horse-2', { name: 'Owner' })
      const editors = [
        await inviteUser(env, admin, `low-e1+${runId}@validation.test`, 'Correct-horse-3', { name: 'Editor1' }),
        await inviteUser(env, admin, `low-e2+${runId}@validation.test`, 'Correct-horse-4', { name: 'Editor2' }),
        await inviteUser(env, admin, `low-e3+${runId}@validation.test`, 'Correct-horse-5', { name: 'Editor3' }),
      ]
      const editorUsers = [owner, ...editors]
      let sampleErrors = 0
      let oomKills = 0
      let peakMemory = idle.memoryPeak
      let maxThrottle = idle.nrThrottled
      let maxThrottleUsec = idle.throttledUsec
      const samplePeak = async () => {
        const s = await readSlice(slice)
        peakSwap = Math.max(peakSwap, s.swapCurrent)
        peakMemory = Math.max(peakMemory, s.memoryPeak, s.memoryCurrent)
        maxThrottle = Math.max(maxThrottle, s.nrThrottled)
        maxThrottleUsec = Math.max(maxThrottleUsec, s.throttledUsec)
        oomKills = Math.max(oomKills, s.memoryEvents.oom_kill ?? 0)
        return s
      }
      // ---------------- compile project matrix ----------------
      const matrixStart = performance.now()
      const projects: Record<string, { id: string; compile: any; verified: boolean }> = {}
      const addMatrix = async (name: string, id: string, marker: string) => {
        await samplePeak()
        const c = await compile(env, owner.jar, id, {})
        let verified = false
        if (c.ok && c.body?.buildId) {
          const log = await api(env, owner.jar, 'GET', `/projects/${id}/builds/${c.body.buildId}/output.log`)
          verified = log.ok && (await log.text()).includes(marker)
        }
        projects[name] = { id, compile: c, verified }
        await samplePeak()
      }
      const articleId = await createProject(env, owner.jar, 'low-article', { 'main.tex': article('ARTICLE_OK') })
      await addMatrix('article', articleId, 'ARTICLE_OK')
      const chineseId = await createProject(env, owner.jar, 'low-chinese', { 'main.tex': chineseDoc('CHINESE_OK') })
      await addMatrix('chinese', chineseId, 'CHINESE_OK')
      const mathId = await createProject(env, owner.jar, 'low-math', { 'main.tex': mathDoc('MATH_OK') })
      await addMatrix('math', mathId, 'MATH_OK')
      const tikzId = await createProject(env, owner.jar, 'low-tikz', { 'main.tex': tikzDoc('TIKZ_OK') })
      await addMatrix('tikz', tikzId, 'TIKZ_OK')
      const bibId = await createProject(env, owner.jar, 'low-bibtex', bibFiles('BIB_OK', false, 30))
      await addMatrix('bibtex', bibId, 'BIB_OK')
      const biberId = await createProject(env, owner.jar, 'low-biber', bibFiles('BIBER_OK', true, 30))
      await addMatrix('biber', biberId, 'BIBER_OK')
      const imagesFiles: Record<string, Buffer | string> = { 'main.tex': `\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\n\\typeout{IMAGES_OK}\n${Array.from({ length: 8 }, (_, i) => `\\includegraphics[width=2cm]{fig${i}.png}`).join('\n')}\n\\end{document}\n` }
      for (let i = 0; i < 8; i++) imagesFiles[`fig${i}.png`] = PNG_1PX
      const imagesId = await createProject(env, owner.jar, 'low-images', imagesFiles)
      await addMatrix('images', imagesId, 'IMAGES_OK')
      // 1001-file project imported as one ZIP.
      const manyItems: Array<{ name: string; data: string }> = [{
        name: 'main.tex',
        data: '\\documentclass{article}\n\\begin{document}\n\\typeout{MANY_OK}\n\\input{parts/f0.tex}\n\\input{parts/f1.tex}\n\\end{document}\n',
      }]
      for (let i = 0; i < 1000; i++) manyItems.push({ name: `parts/f${i}.tex`, data: `Part ${i} text.\n` })
      const manyZip = await makeZip(manyItems)
      const manyRes = await api(env, owner.jar, 'POST', `/projects/import?name=low-many-${runId}`, { body: manyZip, headers: { 'content-type': 'application/zip' } })
      const manyBody = await manyRes.json() as any
      const manyId = manyBody.project?.id
      if (!manyId) throw new Error(`many import failed: ${manyRes.status} ${JSON.stringify(manyBody).slice(0, 200)}`)
      await addMatrix('many1001', manyId, 'MANY_OK')
      const matrixMs = round(performance.now() - matrixStart)
      // Failure + recovery
      const failId = await createProject(env, owner.jar, 'low-fail-recover', { 'main.tex': '\\documentclass{article}\n\\begin{document}\n\\undefinedcommand\n\\end{document}\n' })
      const failedCompile = await compile(env, owner.jar, failId, {})
      await putFile(env, owner.jar, failId, 'main.tex', article('RECOVERED_OK', 2))
      const recoveredCompile = await compile(env, owner.jar, failId, {})
      let recoveredLog = false
      if (recoveredCompile.ok && recoveredCompile.body?.buildId) {
        const l = await api(env, owner.jar, 'GET', `/projects/${failId}/builds/${recoveredCompile.body.buildId}/output.log`)
        recoveredLog = l.ok && (await l.text()).includes('RECOVERED_OK')
      }
      // Timeout + recovery on key profiles.
      let timeoutResult: any = null
      if (profile.timeout) {
        const toId = await createProject(env, owner.jar, 'low-timeout', { 'main.tex': '\\documentclass{article}\n\\begin{document}\n\\loop\\iftrue\\repeat\n\\end{document}\n' })
        const to = await compile(env, owner.jar, toId, {})
        await putFile(env, owner.jar, toId, 'main.tex', article('AFTER_TIMEOUT_OK', 2))
        const after = await compile(env, owner.jar, toId, {})
        timeoutResult = { timeoutStatus: to.body?.status, timeoutElapsedMs: to.elapsedMs, recoveredStatus: after.body?.status, recoveredElapsedMs: after.elapsedMs }
      }
      // ---------------- concurrency waves (10 projects) repeated ----------------
      const waveProjects: string[] = []
      for (let i = 0; i < 10; i++) {
        const copy = await json<any>(env, owner.jar, 'POST', `/projects/${articleId}/copy`, { name: `low-wave-${i}-${runId}` })
        waveProjects.push(copy.id)
      }
      const waves: any[] = []
      for (let r = 0; r < profile.repeats; r++) {
        const waveStart = performance.now()
        const markerBase = `WAVE_${r}_${Date.now()}`
        await Promise.all(waveProjects.map(async (pid, i) => {
          const marker = `${markerBase}_${i}`
          await putFile(env, owner.jar, pid, 'main.tex', article(marker, 2))
        }))
        const sampler = setInterval(() => { void samplePeak().catch(() => { sampleErrors++ }) }, 500)
        const results = await Promise.all(waveProjects.map(async (pid, i) => {
          const marker = `${markerBase}_${i}`
          const c = await compile(env, owner.jar, pid, {})
          let verified = false
          if (c.ok && c.body?.buildId) {
            const log = await api(env, owner.jar, 'GET', `/projects/${pid}/builds/${c.body.buildId}/output.log`)
            verified = log.ok && (await log.text()).includes(marker)
          }
          return { ok: c.ok, status: c.body?.status, verified, elapsedMs: c.elapsedMs }
        }))
        clearInterval(sampler)
        await samplePeak()
        waves.push({ repeat: r, wallMs: round(performance.now() - waveStart), allSuccessAndVerified: results.every(x => x.ok && x.status === 'success' && x.verified), minMs: Math.min(...results.map(x => x.elapsedMs)), maxMs: Math.max(...results.map(x => x.elapsedMs)), cumulativePeakBytes: peakMemory })
      }
      // ---------------- scale clients + mixed workload ----------------
      const scaleId = await createProject(env, owner.jar, 'low-scale', { 'main.tex': '\\documentclass{article}\n\\begin{document}\nScale content.\n\\end{document}\n' })
      for (const e of editors) await addMember(env, owner, scaleId, e, 'editor')
      const docId = await resolveDoc(env, owner.jar, scaleId, 'main.tex')
      // Seed 100 comments on the scale document.
      const seedStart = performance.now()
      const seedClient = await connectCollab(env, owner.cookie(), scaleId, docId)
      await waitFor(() => (seedClient.provider as any).unsyncedChanges === 0, 'scale seed sync', { timeoutMs: 10_000, intervalMs: 5 })
      for (let i = 0; i < 100; i++) await createCommentFromDoc(env, owner.jar, scaleId, docId, `capacity comment ${i}`, 0, 6, seedClient.doc)
      await seedClient.close()
      const seedCommentsMs = round(performance.now() - seedStart)
      // Connection count checks 1/5/10/20.
      const connectScale: any[] = []
      for (const n of [1, 5, 10, 20]) {
        const t = performance.now()
        const clients = await Promise.all(Array.from({ length: n }, () => connectCollab(env, owner.cookie(), scaleId, docId)))
        await Promise.all(clients.map(c => waitFor(() => (c.provider as any).unsyncedChanges === 0, 'client sync', { timeoutMs: 10_000, intervalMs: 5 })))
        const elapsed = round(performance.now() - t)
        connectScale.push({ clients: n, connectAllMs: elapsed })
        await Promise.all(clients.map(c => c.close()))
      }
      // 20 connections, 4 writer identities, 16 passive; compile/comment/snapshot during edits.
      const editorProject = await createProject(env, owner.jar, 'low-mixed-compile', { 'main.tex': article('MIXED_OK', 2) })
      const mixedSampler = setInterval(() => { void samplePeak().catch(() => { sampleErrors++ }) }, 2000)
      const clients = await Promise.all(Array.from({ length: 20 }, async (_, i) => {
        const cookie = i < 4 ? editorUsers[i]!.cookie() : owner.cookie()
        return connectCollab(env, cookie, scaleId, docId)
      }))
      await Promise.all(clients.map(c => waitFor(() => (c.provider as any).unsyncedChanges === 0, 'mixed sync', { timeoutMs: 10_000, intervalMs: 5 })))
      const pending = new Map<string, { sentAt: number; seen: Set<number>; resolved: boolean }>()
      const wsLatencies: number[] = []
      const observer = clients[19]!
      observer.text.observe(event => {
        for (const op of event.delta) {
          if (typeof op.insert !== 'string') continue
          for (const m of op.insert.matchAll(/MIXT(\d+)X/g)) {
            const item = pending.get(m[0]!)
            if (!item || item.resolved) continue
            item.seen.add(1)
            if (item.seen.size >= 1) { item.resolved = true; wsLatencies.push(performance.now() - item.sentAt) }
          }
        }
      })
      const saveTokens = new Map<string, number>()
      const saveLatencies: number[] = []
      let writing = true
      let saveTimeouts = 0, readErrors = 0, saveExpected = 0, comments = 0, snapshots = 0, httpErrors = 0
      const diskObserver = (async () => {
        while (writing || saveTokens.size) {
          if (saveTokens.size) {
            const disk = await readSource(env, owner.jar, scaleId, 'main.tex').catch(() => { readErrors++; return '' })
            const now = performance.now()
            for (const [tok, started] of saveTokens) {
              if (now - started > 15000) { saveTimeouts++; saveTokens.delete(tok) }
              else if (disk.includes(tok)) { saveLatencies.push(now - started); saveTokens.delete(tok) }
            }
          }
          await sleep(100)
        }
      })()
      let seq = 0
      const mixedStart = performance.now()
      const stopAt = performance.now() + (profile.mixedSeconds ?? mixedSeconds) * 1000
      const writerJobs = Array.from({ length: 4 }, async (_, w) => {
        let n = 0
        while (performance.now() < stopAt) {
          const tok = `MIXT${seq++}X`
          const sentAt = performance.now()
          pending.set(tok, { sentAt, seen: new Set(), resolved: false })
          clients[w]!.doc.transact(() => clients[w]!.text.insert(clients[w]!.text.length, ' ' + tok))
          if (n++ % 5 === 0) { saveExpected++; saveTokens.set(tok, sentAt) }
          await sleep(120 + ((w * 37 + n * 17) % 140))
        }
      })
      const apiCommentJob = (async () => {
        let n = 0
        while (performance.now() < stopAt) {
          const body = { docId, start: relPos(clients[0]!.text, 0, 0), end: relPos(clients[0]!.text, 5, -1), content: `mixed comment ${n++}` }
          const res = await api(env, owner.jar, 'POST', `/projects/${scaleId}/review/threads`, { json: body })
          await res.text()
          if (res.ok) comments++; else httpErrors++
          await sleep(1800)
        }
      })()
      const snapshotJob = (async () => {
        while (performance.now() < stopAt) {
          const res = await api(env, owner.jar, 'POST', `/projects/${scaleId}/history/commit`, { json: { message: 'mixed snapshot' } })
          await res.text()
          if (res.ok) snapshots++; else httpErrors++
          await sleep(3000)
        }
      })()
      const compileMarkers: any[] = []
      const compileJob = (async () => {
        let n = 0
        while (performance.now() < stopAt) {
          const marker = `MIXCOMPILE_${n++}_${Date.now()}`
          try {
            await putFile(env, owner.jar, editorProject, 'main.tex', article(marker, 2))
            const c = await compile(env, owner.jar, editorProject, {})
            let verified = false
            if (c.ok && c.body?.buildId) {
              const log = await api(env, owner.jar, 'GET', `/projects/${editorProject}/builds/${c.body.buildId}/output.log`)
              verified = log.ok && (await log.text()).includes(marker)
            }
            compileMarkers.push({ marker, ok: c.ok, status: c.body?.status, verified, elapsedMs: c.elapsedMs })
          } catch (err) { compileMarkers.push({ marker, error: String(err) }) }
          await sleep(1500)
        }
      })()
      await Promise.all([...writerJobs, apiCommentJob, snapshotJob, compileJob])
      writing = false
      await diskObserver
      const pg = await openPg(env)
      await waitFor(() => clients.every(c => c.synced() && c.text.toString() === clients[0]!.text.toString()), 'peer convergence')
      const canonical = clients[0]!.text.toString()
      const converged = await waitFor(async () =>
        clients.every(c => c.synced() && c.text.toString() === canonical) &&
        await storedDocText(pg, docId) === canonical &&
        await readSource(env, owner.jar, scaleId, 'main.tex') === canonical,
        'whole document convergence', { timeoutMs: 15000, intervalMs: 150 }).then(() => true, () => false)
      await pg.end()
      await Promise.all(clients.map(c => c.close()))
      clearInterval(mixedSampler)
      await samplePeak()
      const mixedMs = round(performance.now() - mixedStart)
      const expectedText = await readSource(env, owner.jar, scaleId, 'main.tex').catch(() => { readErrors++; return '' })
      const occurrences = new Map<string, number>()
      for (const tok of expectedText.match(/MIXT[0-9]+X/g) ?? []) occurrences.set(tok, (occurrences.get(tok) ?? 0) + 1)
      const missingTokens = [...pending.keys()].filter(t => occurrences.get(t) !== 1)
      // Drain queue and verify service still compiles.
      await openRedis(env).then(async r => { await r.quit() }).catch(() => {})
      await sleep(1000)
      await putFile(env, owner.jar, editorProject, 'main.tex', article('AFTER_MIXED_OK', 2))
      const afterMixed = await compile(env, owner.jar, editorProject, {})
      let afterMixedLog = false
      if (afterMixed.ok && afterMixed.body?.buildId) {
        const l = await api(env, owner.jar, 'GET', `/projects/${editorProject}/builds/${afterMixed.body.buildId}/output.log`)
        afterMixedLog = l.ok && (await l.text()).includes('AFTER_MIXED_OK')
      }
      const finalSlice = await samplePeak()
      const unchangedServices = (await inspectBudget(env, vmName ? null : slice)) === initialServices
      const profileReport = {
        unchangedServices,
        profile: { ...profile }, slice: vmName ? null : slice, serverCgroup: srvMax, sharedCpuMax: vmName ? null : idle.cpuMax,
        guest: vmName ? { cpus: profile.cpus, memoryTotal: Number(idle.memoryMax), peakUsed: peakMemory, finalUsed: finalSlice.memoryCurrent } : null, coldStartMs,
        idle: { memoryCurrentBytes: idle.memoryCurrent, memoryPeakBytes: idle.memoryPeak, swapCurrent: idle.swapCurrent, swapMax: idle.swapMax, cpuUsec: idle.cpuUsec, pids: idle.pids },
        compilerReadyLine: readyLine.trim(),
        compileMatrix: Object.fromEntries(Object.entries(projects).map(([k, v]) => [k, { ok: v.compile.ok, status: v.compile.body?.status, elapsedMs: v.compile.elapsedMs, verified: v.verified }])),
        compileMatrixMs: matrixMs,
        failureRecovery: { failedStatus: failedCompile.body?.status, recoveredStatus: recoveredCompile.body?.status, recoveredVerified: recoveredLog },
        timeout: timeoutResult,
        waves,
        seedCommentsMs,
        connectScale,
        mixed: {
          durationMs: mixedMs, connections: 20, writerIdentities: 4, tokens: seq, wsLatencyMs: stats(wsLatencies), savesSamples: saveLatencies.length, savesMs: stats(saveLatencies),
          over5sSaves: saveLatencies.filter(x => x > 5000).length, missingTokens: missingTokens.length,
          commentsSeeded: 100, commentsDuringLoad: comments, snapshots, httpErrors, saveTimeouts, readErrors, saveExpected, converged, compileDuringLoad: { calls: compileMarkers.length, successesVerified: compileMarkers.filter(c => c.verified).length, details: compileMarkers },
          afterMixed: { ok: afterMixed.ok, status: afterMixed.body?.status, logVerified: afterMixedLog },
        },
        resources: {
          sampleErrors, peakSwap, sharedCgroupPeakBytes: vmName ? null : peakMemory, sharedCgroupFinalCurrentBytes: vmName ? null : finalSlice.memoryCurrent,
          sharedCgroupMemoryMax: vmName ? null : finalSlice.memoryMax, swapCurrent: finalSlice.swapCurrent, swapMax: finalSlice.swapMax,
          oomKill: oomKills, memoryEvents: finalSlice.memoryEvents, nrThrottled: vmName ? null : maxThrottle, throttledUsec: vmName ? null : maxThrottleUsec,
        },
        errors: [],
      }
      const okProfile = Object.values(projects).every((p: any) => p.compile.ok && p.compile.body?.status === 'success' && p.verified) &&
        failedCompile.body?.status === 'failure' && recoveredCompile.body?.status === 'success' && recoveredLog &&
        (!timeoutResult || (timeoutResult.timeoutStatus === 'timeout' && timeoutResult.recoveredStatus === 'success')) &&
        waves.every((w: any) => w.allSuccessAndVerified) &&
        missingTokens.length === 0 && converged && wsLatencies.length === seq && seq > 0 &&
        saveTimeouts === 0 && readErrors === 0 && saveExpected === saveLatencies.length && httpErrors === 0 &&
        comments > 0 && snapshots > 0 && compileMarkers.length > 0 && mixedMs >= mixedSeconds * 1000 &&
        compileMarkers.every(c => c.verified && c.status === 'success') &&
        afterMixed.ok && afterMixedLog &&
        unchangedServices && sampleErrors === 0 && finalSlice.memoryEvents.oom_kill === 0 && oomKills === 0
      report.profiles[id] = { ...profileReport, ok: okProfile }
      check(`Profile ${id} (${profile.cpus}C/${profile.memGiB}GiB/${profile.concurrency ?? 'auto'}): matrix, failure/timeout, waves, mixed load and recovery`, okProfile, {
        coldStartMs, idleMB: round(idle.memoryCurrent / 1024 / 1024), peakMB: round(peakMemory / 1024 / 1024), oomKill: oomKills,
        matrix: profileReport.compileMatrix, waves: waves.map(w => ({ wallMs: w.wallMs, ok: w.allSuccessAndVerified })),
        mixedWsP95: profileReport.mixed.wsLatencyMs.p95, compileMixed: profileReport.mixed.compileDuringLoad, timeout: timeoutResult,
      })
      await compose(env, ['down', '-v', '--remove-orphans'], { allowFailure: true, env: composeEnv, timeout: 90_000 })
      if (!vmName) await sh(sliceTool, ['destroy', slice]).catch(() => {})
    } catch (err) {
      report.errors.push(`Profile ${id}: ${String((err as Error).stack ?? err)}`)
      console.error(`PROFILE ${id} ERROR`, err)
      await compose(env, ['down', '-v', '--remove-orphans'], { allowFailure: true, env: composeEnv, timeout: 90_000 }).catch(() => {})
      if (!vmName) await sh(sliceTool, ['destroy', slice]).catch(() => {})
    }
    await fs.writeFile(outFile, JSON.stringify(report, null, 2)).catch(() => {})
  }
  await docker(['rm', '-f', 'coltex-lowcfg-cgroup-reader'], { allowFailure: true })
  report.finishedAt = new Date().toISOString()
  report.ok = report.checks.length === selected.length && report.errors.length === 0 && report.checks.every((c: any) => c.ok)
  await fs.writeFile(outFile, JSON.stringify(report, null, 2))
  console.log(JSON.stringify({ ok: report.ok, outFile, profiles: Object.keys(report.profiles), failed: report.checks.filter((c: any) => !c.ok).map((c: any) => c.name), errors: report.errors.length }))
  setTimeout(() => process.exit(report.ok ? 0 : 1), 50).unref()
  process.exit(report.ok ? 0 : 1)
}

await main()
