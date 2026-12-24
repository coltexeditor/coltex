// Kill the server while a history snapshot is in flight, repeatedly, on a
// disposable validation stack; verify git integrity, atomic branch update,
// retry and residual staging/temp files.
import fs from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { api, compose, containerName, createProject, docker, historyVersions, json, parseFlags, putFile, setupAdmin, sleep, stats, valEnv, waitFor, waitHealthy } from './lib.ts'

const execFileAsync = promisify(execFile)
const { flags } = parseFlags()
const env = valEnv()
const server = containerName(env, 'server')
const outFile = flags.out ?? '/tmp/coltex-validation-snapshot-fault.json'
const report: any = { base: env.base, project: env.project, startedAt: new Date().toISOString(), rounds: [], checks: [], errors: [] }
const check = (name: string, ok: boolean, detail: any = {}) => {
  report.checks.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${JSON.stringify(detail).slice(0, 1000)}`)
}
async function crashServer() {
  if (!/^coltex-validation(?:-[a-z0-9]+)?-server-1$/.test(server)) throw new Error('Refusing non-test server')
  await docker(['kill', '--signal=KILL', server])
  await docker(['start', server])
}
async function gitCheck(repo: string) {
  const fsck = await execFileAsync('git', ['--git-dir', repo, 'fsck', '--full', '--strict', '--no-progress']).then(r => ({ ok: true, output: (r.stdout + r.stderr).trim() }), e => ({ ok: false, output: String(e.stderr ?? e.message).trim() }))
  const count = await execFileAsync('git', ['--git-dir', repo, 'rev-list', '--count', 'HEAD']).then(r => Number(r.stdout.trim()), () => 0)
  const head = await execFileAsync('git', ['--git-dir', repo, 'rev-parse', 'HEAD']).then(r => r.stdout.trim(), () => '')
  return { fsckOk: fsck.ok && !fsck.output, fsckOutput: fsck.output.slice(0, 300), commitCount: count, head }
}

async function main() {
  try {
    await waitHealthy(env, 30_000)
    const admin = await setupAdmin(env)
    const jar = admin.jar
    const projectId = await createProject(env, jar, 'SnapshotFault ' + Date.now(), { 'main.tex': '\\documentclass{article}\n\\begin{document}\nSnapshot fault.\n\\end{document}\n' })
    const files = 40
    const fileSize = 2 * 1024 * 1024
    for (let i = 0; i < files; i++) await putFile(env, jar, projectId, `data/f${i}.bin`, Buffer.alloc(fileSize, i + 1))
    const repo = path.join(env.dataDir, 'data', 'history', `${projectId}.git`)
    // Establish a baseline snapshot and measure how long a full 80MB snapshot takes.
    const baseStart = performance.now()
    const baseCommit = await json<any>(env, jar, 'POST', `/projects/${projectId}/history/commit`, { message: 'baseline' })
    const baselineMs = Math.round(performance.now() - baseStart)
    const baselineGit = await gitCheck(repo)
    report.baseline = { commit: baseCommit, baselineMs, ...baselineGit }
    // Run three kill-during-snapshot attempts.
    for (let r = 0; r < 3; r++) {
      for (let i = 0; i < files; i++) await putFile(env, jar, projectId, `data/f${i}.bin`, Buffer.alloc(fileSize, 100 + r * files + i))
      const before = await gitCheck(repo)
      const started = performance.now()
      const request = api(env, jar, 'POST', `/projects/${projectId}/history/commit`, { json: { message: `killed-${r}` }, signal: AbortSignal.timeout(15_000) })
        .then(async res => ({ status: res.status, body: (await res.text()).slice(0, 200) }), err => ({ error: String(err) }))
      await waitFor(async () => {
        const dir = (await fs.readdir(repo)).find(name => /^import-[a-zA-Z0-9]{6}$/.test(name))
        return !!dir && await fs.readFile(path.join(repo, dir, '.coltex-staging'), 'utf8').catch(() => '') === 'snapshot'
      }, 'snapshot staging is active', { timeoutMs: 5000, intervalMs: 5 })
      const killedAt = Math.round(performance.now() - started)
      await crashServer()
      const reqResult = await request
      const restartStart = performance.now()
      await waitHealthy(env, 30_000)
      const restartMs = Math.round(performance.now() - restartStart)
      await sleep(800)
      const after = await gitCheck(repo)
      const entries = await fs.readdir(repo).catch(() => [])
      const staging = entries.filter(n => n.startsWith('import-'))
      const tempOther = entries.filter(n => n.startsWith('tmp_') || n.endsWith('.lock'))
      // Listing history checkpoints the tree. Retry the interrupted request first,
      // without modifying any files or invoking a side-effecting read.
      const retryStart = performance.now()
      const retry = await api(env, jar, 'POST', `/projects/${projectId}/history/commit`, { json: { message: `retry-${r}` } })
      const retryBody: any = await retry.json().catch(() => ({}))
      const retryMs = Math.round(performance.now() - retryStart)
      const afterRetry = await gitCheck(repo)
      const entriesAfter = await fs.readdir(repo).catch(() => [])
      const tree = await execFileAsync('git', ['--git-dir', repo, 'ls-tree', '-r', 'HEAD', '--', 'data'])
      const objects = new Set(tree.stdout.trim().split('\n'))
      const exact = objects.size === files && Array.from({ length: files }, (_, i) => {
        const hash = createHash('sha1').update('blob ' + fileSize + '\0').update(Buffer.alloc(fileSize, 100 + r * files + i)).digest('hex')
        return objects.has('100644 blob ' + hash + '\tdata/f' + i + '.bin')
      }).every(Boolean)
      const apiHistory = await historyVersions(env, jar, projectId)
      report.rounds.push({ round: r, exact, killedAtMs: killedAt, request: reqResult, restartMs, before, after, stagingDirsAfterKill: staging, otherTempFiles: tempOther, apiHistoryVersions: apiHistory.versions?.length, retry: { status: retry.status, created: retryBody.created, ms: retryMs }, remainingImports: entriesAfter.filter(f => f.startsWith('import-')), afterRetry })
    }
    const ok = report.rounds.length === 3 && report.rounds.every((r: any) =>
      r.exact && r.request.error && r.stagingDirsAfterKill.length > 0 && r.after.head === r.before.head &&
      r.afterRetry.head !== r.before.head && r.afterRetry.commitCount === r.before.commitCount + 1 && !r.remainingImports.length && r.after.fsckOk && r.afterRetry.fsckOk && r.retry.status === 200 && r.retry.created === true)
    check('server killed mid-snapshot: git stays valid, retried snapshot succeeds', ok, report.rounds.map((r: any) => ({ round: r.round, request: r.request, fsckAfter: r.after.fsckOk, commits: [r.before.commitCount, r.after.commitCount, r.afterRetry.commitCount], stagingDirsAfterKill: r.stagingDirsAfterKill, retry: r.retry })))
    const leftovers = report.rounds.map((r: any) => r.stagingDirsAfterKill.length)
    report.leftoverSummary = { stagingDirsPerRound: leftovers, note: 'Staging directories counted immediately after restart must be gone after the next successful import.' }
  } catch (err) {
    report.errors.push(String((err as Error).stack ?? err))
    console.error('ERROR', err)
  } finally {
    report.finishedAt = new Date().toISOString()
    report.ok = report.errors.length === 0 && report.checks.every((c: any) => c.ok)
    await fs.writeFile(outFile, JSON.stringify(report, null, 2))
    console.log(JSON.stringify({ ok: report.ok, outFile, checks: report.checks.length, failed: report.checks.filter((c: any) => !c.ok).map((c: any) => c.name), errors: report.errors.length }))
    setTimeout(() => process.exit(report.ok ? 0 : 1), 50).unref()
    process.exit(report.ok ? 0 : 1)
  }
}

await main()
