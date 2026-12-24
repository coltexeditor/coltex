// PostgreSQL short outage/recovery on a disposable validation stack.
// Records whether the server process survives a stopped PostgreSQL, what the
// browser sees, and whether offline browser edits converge after recovery.
import fs from 'node:fs/promises'
import { api, connectCollab, containerName, createProject, docker, json, openPg, parseFlags, readSource, resolveDoc, setupAdmin, sleep, storedDocText, valEnv, waitFor, waitHealthy } from './lib.ts'

const { flags } = parseFlags()
const env = valEnv()
const server = containerName(env, 'server')
const postgres = containerName(env, 'postgres')
const outFile = flags.out ?? '/tmp/coltex-validation-pg-outage.json'
const report: any = { startedAt: new Date().toISOString(), checks: [], sections: {}, errors: [] }
const check = (name: string, ok: boolean, detail: any = {}) => { report.checks.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${JSON.stringify(detail).slice(0, 1000)}`) }
async function main() {
  try {
    await waitHealthy(env, 30_000)
    const admin = await setupAdmin(env)
    const projectId = await createProject(env, admin.jar, 'PgOutage ' + Date.now(), { 'main.tex': '\\documentclass{article}\n\\begin{document}\nBase.\n\\end{document}\n' })
    const docId = await resolveDoc(env, admin.jar, projectId, 'main.tex')
    const client = await connectCollab(env, admin.cookie(), projectId, docId)
    await waitFor(() => (client.provider as any).unsyncedChanges === 0, 'initial sync', { timeoutMs: 10_000, intervalMs: 5 })
    const baseline = `PG_BASE_${Date.now()}`
    client.doc.transact(() => client.text.insert(0, `% ${baseline}\n`))
    await waitFor(() => client.provider.unsyncedChanges === 0, 'baseline ack', { timeoutMs: 10_000, intervalMs: 5 })
    await waitFor(async () => (await readSource(env, admin.jar, projectId, 'main.tex')).includes(baseline), 'baseline saved', { timeoutMs: 15_000, intervalMs: 20 })
    if (!env.project.startsWith('coltex-validation')) throw new Error('Expected disposable validation stack')
    const previous = Number((await docker(['inspect', '-f', '{{.RestartCount}}', server])).stdout.trim())
    const stopStart = performance.now()
    await docker(['stop', '-t', '10', postgres], { allowFailure: true, timeout: 20_000 })
    const injected = (await docker(['inspect', '-f', '{{.State.Running}}', postgres])).stdout.trim() === 'false'
    const stopMs = Math.round(performance.now() - stopStart)
    await sleep(2500)
    const serverStatusDuring = (await docker(['inspect', '-f', '{{.State.Status}} restarts={{.RestartCount}}', server])).stdout.trim()
    const restartsDuring = Number((await docker(['inspect', '-f', '{{.RestartCount}}', server])).stdout.trim() || 0)
    const healthDuring = await api(env, admin.jar, 'GET', '/health', { signal: AbortSignal.timeout(3000) }).then(r => r.status, () => 0)
    const projectStatus = await api(env, admin.jar, 'GET', '/projects', { signal: AbortSignal.timeout(5000) }).then(r => r.status, () => 0)
    const logsDuring = await docker(['logs', '--tail', '200', server], { allowFailure: true })
    const crashEvidence = (logsDuring.stdout + logsDuring.stderr).match(/Unhandled 'error' event|terminating connection due to administrator command|ECONNREFUSED|ENOTFOUND postgres/g)?.slice(-8) ?? []
    const offline = `PG_OFFLINE_${Date.now()}`
    client.doc.transact(() => client.text.insert(0, `% ${offline}\n`))
    await sleep(1500)
    // Bring PostgreSQL back; the container restart policy should bring the server back.
    await docker(['start', postgres], { allowFailure: true })
    const recoverStart = performance.now()
    await waitFor(async () => (await docker(['exec', postgres, 'pg_isready', '-U', 'coltex', '-d', 'coltex'], { allowFailure: true })).code === 0, 'postgres ready', { timeoutMs: 30_000, intervalMs: 250 })
    await waitHealthy(env, 30_000)
    const recoveryMs = Math.round(performance.now() - recoverStart)
    const serverStatusAfter = (await docker(['inspect', '-f', '{{.State.Status}} restarts={{.RestartCount}}', server])).stdout.trim()
    // Client should reconnect and resync its offline edit.
    await waitFor(() => client.status() === 'connected' && client.provider.isSynced, 'client reconnect', { timeoutMs: 20_000, intervalMs: 100 }).catch(() => {})
    await sleep(1000)
    await waitFor(async () => (await readSource(env, admin.jar, projectId, 'main.tex')).includes(offline), 'offline edit persisted after recovery', { timeoutMs: 20_000, intervalMs: 100 }).catch(() => {})
    const fileAfter = await readSource(env, admin.jar, projectId, 'main.tex')
    const pg = await openPg(env)
    const stateAfter = await storedDocText(pg, docId)
    await pg.end()
    await client.close()
    report.sections = {
      stopMs, serverStatusDuring, restartsDuring, healthDuring, projectStatus, crashEvidence,
      offlineEdit: offline, recovered: { recoveryMs, serverStatusAfter, clientReconnected: client.status() === 'connected', fileHasBaseline: fileAfter.includes(baseline), fileHasOffline: fileAfter.includes(offline), dbStateHasOffline: stateAfter?.includes(offline) ?? false },
    }
    const stopped = (await docker(['inspect', '-f', '{{.State.Running}}', postgres])).stdout.trim()
    check('PostgreSQL outage does not crash the API', injected && restartsDuring === previous && serverStatusDuring.startsWith('running') && healthDuring === 200 && projectStatus === 503 && stopped === 'true', { serverStatusDuring, restartsDuring, healthDuring, projectStatus, crashEvidence })
    check('after PostgreSQL returns, client resyncs its edit and data is saved', stateAfter === fileAfter && report.sections.recovered.clientReconnected && report.sections.recovered.fileHasBaseline && report.sections.recovered.fileHasOffline && report.sections.recovered.dbStateHasOffline, report.sections.recovered)
  } catch (err) {
    report.errors.push(String((err as Error).stack ?? err))
    console.error('ERROR', err)
    await docker(['start', postgres], { allowFailure: true }).catch(() => {})
    await waitHealthy(env, 30_000).catch(() => {})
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
