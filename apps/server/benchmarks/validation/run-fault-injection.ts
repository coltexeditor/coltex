// Controlled fault-injection validation against a disposable validation stack.
// All destructive actions target only the -validation containers and data dir.
import fs from 'node:fs/promises'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { Queue } from 'bullmq'
import * as Y from 'yjs'
import * as review from '@coltex/review'
import {
  api, commitHistory, compile, compose, connectCollab, containerName, createProject, diskExists, docker, getFile,
  historyVersions, json, makeArticle, makeText, openPg, parseFlags, putFile, readDiskFile, readSource, resolveDoc,
  round, setupAdmin, signIn, sleep, stats, storedDocText, valEnv, waitFor, waitHealthy,
} from './lib.ts'

const execFileAsync = promisify(execFile)
const { flags } = parseFlags()
const env = valEnv()
const outFile = flags.out ?? '/tmp/coltex-validation-fault-injection.json'
const server = containerName(env, 'server')
const postgres = containerName(env, 'postgres')
const valkey = containerName(env, 'valkey')
const compiler = containerName(env, 'compiler')
const report: any = { base: env.base, project: env.project, startedAt: new Date().toISOString(), scenarios: {}, checks: [], errors: [] }
const check = (name: string, ok: boolean, detail: any = {}) => {
  report.checks.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${JSON.stringify(detail)}`)
}
const diskHas = async (projectId: string, file: string, token: string) => {
  try { return (await readDiskFile(env, projectId, file)).toString('utf8').includes(token) } catch { return false }
}
const dbHas = async (pg: any, docId: string, token: string) => {
  try { return ((await storedDocText(pg, docId)) ?? '').includes(token) } catch { return false }
}
async function restartServer(healthyTimeout = 30_000) {
  const t = performance.now()
  await docker(['start', server]).catch(() => {})
  await waitHealthy(env, healthyTimeout)
  return round(performance.now() - t)
}
async function crashContainer(container: string): Promise<boolean> {
  if (!/^coltex-validation(?:-[a-z0-9]+)?-(server|compiler)-1$/.test(container)) throw new Error('Refusing non-test container')
  await docker(['kill', '--signal=KILL', container])
  await docker(['start', container])
  return true
}
async function waitContainerUp(container: string, timeoutMs = 20_000) {
  await waitFor(async () => (await docker(['inspect', '-f', '{{.State.Running}}', container], { allowFailure: true })).stdout.trim() === 'true', `${container} running`, { timeoutMs, intervalMs: 200 })
}
async function waitPostgres(timeoutMs = 30_000) {
  await waitFor(async () => (await docker(['exec', postgres, 'pg_isready', '-U', 'coltex', '-d', 'coltex'], { allowFailure: true })).code === 0, 'postgres ready', { timeoutMs, intervalMs: 250 })
}
function makeHeavyBiber() {
  const entries = Array.from({ length: 60 }, (_, i) => `@article{ref${i},\n  author = {Author ${i} and Coauthor ${i}},\n  title = {Synthetic Reference ${i}},\n  journal = {Journal of Synthetic Results},\n  volume = {${i + 1}},\n  pages = {${i + 1}--${i + 12}},\n  year = {${2000 + (i % 25)}},\n  publisher = {Bench Press}\n}`).join('\n\n') + '\n'
  const cites = Array.from({ length: 45 }, (_, i) => `\\cite{ref${i}}`).join(', ')
  return {
    'main.tex': `\\documentclass{article}\n\\usepackage[margin=1in]{geometry}\n\\usepackage[backend=biber,style=numeric]{biblatex}\n\\addbibresource{refs.bib}\n\\begin{document}\n\\title{Fault injection heavy paper}\\author{Validation}\\maketitle\n\\section{References}\nA large bibliography is cited here: ${cites}.\n\\printbibliography\n\\end{document}\n`,
    'refs.bib': entries,
  }
}
async function compileWithLog(jar: any, projectId: string, marker?: string, timeoutMs = 120_000) {
  const started = performance.now()
  try {
    const res = await api(env, jar, 'POST', `/projects/${projectId}/compile`, { json: {}, signal: AbortSignal.timeout(timeoutMs) })
    const text = await res.text()
    let body: any = null
    try { body = JSON.parse(text) } catch { body = text }
    let logHasMarker: boolean | null = null
    if (marker && res.ok && body?.buildId) {
      const log = await api(env, jar, 'GET', `/projects/${projectId}/builds/${body.buildId}/output.log`)
      logHasMarker = log.ok ? (await log.text()).includes(marker) : null
    }
    return { ok: res.ok, httpStatus: res.status, status: body?.status, buildId: body?.buildId, body: typeof body === 'string' ? body.slice(0, 300) : body, elapsedMs: round(performance.now() - started), logHasMarker }
  } catch (err) {
    return { ok: false, httpStatus: 0, error: String(err), elapsedMs: round(performance.now() - started) }
  }
}

async function main() {
  const admin = await setupAdmin(env)
  let owner = await signIn(env, 'owner@validation.test', 'Correct-horse-2').catch(() => undefined)
  if (!owner) owner = admin // a fresh stack uses the admin account for basic scenarios
  let pg = await openPg(env)

  // ------------------------------------------------------- 1 graceful restart
  try {
    const project = await createProject(env, owner.jar, 'Fault graceful restart ' + Date.now(), { 'main.tex': makeText(16 * 1024) })
    const docId = await resolveDoc(env, owner.jar, project, 'main.tex')
    const client = await connectCollab(env, owner.cookie(), project, docId)
    await waitFor(() => (client.provider as any).unsyncedChanges === 0, 'graceful ack', { timeoutMs: 10_000, intervalMs: 5 })
    const rounds: any[] = []
    for (let i = 0; i < 3; i++) {
      const token = `GRACEFUL_${i}_${Date.now()}`
      client.doc.transact(() => client.text.insert(0, `% ${token}\n`))
      await waitFor(() => (client.provider as any).unsyncedChanges === 0, 'graceful edit ack', { timeoutMs: 10_000, intervalMs: 2 })
      const ackAt = performance.now()
      const stopStart = performance.now()
      const stopResult = await docker(['stop', '-t', '15', server], { allowFailure: true, timeout: 30_000 })
      const stopMs = round(performance.now() - stopStart)
      const stopOk = stopResult.code === 0
      const startMs = await restartServer(30_000)
      await sleep(2500)
      const diskOk = await diskHas(project, 'main.tex', token)
      const dbOk = await dbHas(pg, docId, token)
      const apiText = await readSource(env, owner.jar, project, 'main.tex')
      // Wait for the client provider to reconnect and prove it by editing again.
      let reconnected = false
      try {
        await waitFor(() => client.status() === 'connected' && client.provider.isSynced, 'client reconnect', { timeoutMs: 15_000, intervalMs: 100 })
        reconnected = true
      } catch { /* recorded */ }
      let postRestartEditOk = false
      if (reconnected) {
        const afterToken = `GRACEFUL_AFTER_${rounds.length}_${Date.now()}`
        client.doc.transact(() => client.text.insert(0, `% ${afterToken}\n`))
        await waitFor(() => (client.provider as any).unsyncedChanges === 0, 'post restart edit ack', { timeoutMs: 10_000, intervalMs: 5 }).catch(() => {})
        postRestartEditOk = await waitFor(() => diskHas(project, 'main.tex', afterToken), 'post restart edit disk', { timeoutMs: 10_000, intervalMs: 20 }).then(() => true, () => false)
      }
      rounds.push({ token, stopOk, stopWithin15s: stopMs < 14_500, stopMs, startMs, ackToHealthyMs: round(performance.now() - ackAt), diskOk, dbOk, apiOk: apiText.includes(token), reconnected, postRestartEditOk })
    }
    report.scenarios.gracefulRestart = rounds
    check('graceful server stop/start preserves acknowledged edits (3 rounds)', rounds.every(r => r.stopOk && r.diskOk && r.dbOk && r.apiOk && r.postRestartEditOk), rounds)
    check('graceful server stop exits within 15s with an active client', rounds.every(r => r.stopWithin15s), rounds.map(r => ({ stopMs: r.stopMs })))
    await client.close()
  } catch (err) {
    report.errors.push('graceful: ' + String((err as Error).stack ?? err))
    await docker(['start', server]).catch(() => {})
    await waitHealthy(env, 30_000).catch(() => {})
  }

  // ------------------------------------ 2 SIGKILL after ack, client reconnects
  try {
    const project = await createProject(env, owner.jar, 'Fault kill reconnect ' + Date.now(), { 'main.tex': makeText(16 * 1024) })
    const docId = await resolveDoc(env, owner.jar, project, 'main.tex')
    const client = await connectCollab(env, owner.cookie(), project, docId)
    await waitFor(() => (client.provider as any).unsyncedChanges === 0, 'kill reconnect initial ack', { timeoutMs: 10_000, intervalMs: 5 })
    let expected = client.text.toString()
    const rounds: any[] = []
    for (let i = 0; i < 3; i++) {
      const token = `KILL_RECONNECT_${i}_${Date.now()}`
      const sent = performance.now()
      client.doc.transact(() => client.text.insert(0, `% ${token}\n`))
      await waitFor(() => (client.provider as any).unsyncedChanges === 0, 'kill reconnect ack', { timeoutMs: 10_000, intervalMs: 2 })
      const ackMs = round(performance.now() - sent)
      await crashContainer(server)
      // Docker start is explicit after administrative KILL.
      const started = performance.now()
      await waitHealthy(env, 30_000)
      const restartMs = round(performance.now() - started)
      expected = '% ' + token + '\n' + expected
      await waitFor(() => client.status() === 'connected' && client.synced(), 'provider reconnect after kill', { timeoutMs: 20_000, intervalMs: 100 })
      await waitFor(() => dbHas(pg, docId, token), 'committed after restart', { timeoutMs: 15_000, intervalMs: 50 })
      const diskOk = (await readDiskFile(env, project, 'main.tex')).toString() === expected
      const dbOk = await storedDocText(pg, docId) === expected
      const apiOk = await readSource(env, owner.jar, project, 'main.tex') === expected
      rounds.push({ token, ackMs, restartMs, reconnected: client.status() === 'connected' && client.text.toString() === expected, diskOk, dbOk, apiOk })
    }
    report.scenarios.killWithClientConnected = rounds
    check('hard server kill with connected client recovers acknowledged edit via client resync (3 rounds)', rounds.every(r => r.reconnected && r.diskOk && r.dbOk && r.apiOk), rounds)
    await client.close()
  } catch (err) {
    report.errors.push('kill reconnect: ' + String((err as Error).stack ?? err))
    await restartServer(30_000).catch(() => {})
  }

  // ------------------- 3 SIGKILL after ack + client destroyed before restart
  try {
    const rounds: any[] = []
    for (let i = 0; i < 3; i++) {
      const project = await createProject(env, owner.jar, `Fault kill closed ${i} ${Date.now()}`, { 'main.tex': makeText(16 * 1024) })
      const docId = await resolveDoc(env, owner.jar, project, 'main.tex')
      const client = await connectCollab(env, owner.cookie(), project, docId)
      await waitFor(() => (client.provider as any).unsyncedChanges === 0, 'kill closed initial ack', { timeoutMs: 10_000, intervalMs: 5 })
      const token = `KILL_CLOSED_${i}_${Date.now()}`
      const sent = performance.now()
      client.doc.transact(() => client.text.insert(0, `% ${token}\n`))
      await waitFor(() => (client.provider as any).unsyncedChanges === 0, 'kill closed edit ack', { timeoutMs: 10_000, intervalMs: 2 })
      const ackMs = round(performance.now() - sent)
      const expected = client.text.toString()
      let committed = false
      client.provider.on('stateless', ({ payload }: { payload: string }) => { if (payload === 'coltex/saved:71') committed = true })
      client.provider.sendStateless('coltex/watch:71')
      await waitFor(() => committed, 'durable confirmation', { timeoutMs: 15_000, intervalMs: 5 })
      const durableMs = round(performance.now() - sent)
      await crashContainer(server)
      await client.close() // browser/tab gone before the server restarts
      await waitHealthy(env, 30_000)
      await sleep(3000)
      const diskOk = await diskHas(project, 'main.tex', token)
      const dbOk = await dbHas(pg, docId, token)
      const apiText = await readSource(env, owner.jar, project, 'main.tex')
      rounds.push({ token, ackMs, durableMs, diskOk, dbOk, apiOk: apiText === expected,
        lost: apiText !== expected || (await readDiskFile(env, project, 'main.tex')).toString() !== expected || await storedDocText(pg, docId) !== expected })
    }
    // Control: wait until disk has the token before the kill.
    const controlProject = await createProject(env, owner.jar, `Fault kill control ${Date.now()}`, { 'main.tex': makeText(16 * 1024) })
    const controlDoc = await resolveDoc(env, owner.jar, controlProject, 'main.tex')
    const controlClient = await connectCollab(env, owner.cookie(), controlProject, controlDoc)
    await waitFor(() => (controlClient.provider as any).unsyncedChanges === 0, 'control initial', { timeoutMs: 10_000, intervalMs: 5 })
    const controlToken = `KILL_CONTROL_${Date.now()}`
    controlClient.doc.transact(() => controlClient.text.insert(0, `% ${controlToken}\n`))
    await waitFor(() => diskHas(controlProject, 'main.tex', controlToken), 'control persisted', { timeoutMs: 10_000, intervalMs: 20 })
    await crashContainer(server)
    await controlClient.close()
    await waitHealthy(env, 30_000)
    await sleep(1500)
    const controlDisk = await diskHas(controlProject, 'main.tex', controlToken)
    report.scenarios.killWithClosedClient = { rounds, controlAfterPersisted: { diskOk: controlDisk, dbOk: await dbHas(pg, controlDoc, controlToken) } }
    const anyLost = rounds.some(r => r.lost)
    check('hard kill after durable confirmation with no client', !anyLost, { rounds, control: report.scenarios.killWithClosedClient.controlAfterPersisted, note: 'FAIL indicates UI Saved precedes durable persistence' })
  } catch (err) {
    report.errors.push('kill closed: ' + String((err as Error).stack ?? err))
    await restartServer(30_000).catch(() => {})
  }

  // ----------------------------------------- 4 PostgreSQL outage during save
  try {
    const project = await createProject(env, owner.jar, 'Fault postgres down ' + Date.now(), { 'main.tex': makeText(16 * 1024) })
    const docId = await resolveDoc(env, owner.jar, project, 'main.tex')
    const client = await connectCollab(env, owner.cookie(), project, docId)
    await waitFor(() => (client.provider as any).unsyncedChanges === 0, 'pg initial ack', { timeoutMs: 10_000, intervalMs: 5 })
    const baseline = `PG_BASE_${Date.now()}`
    client.doc.transact(() => client.text.insert(0, `% ${baseline}\n`))
    await waitFor(() => diskHas(project, 'main.tex', baseline), 'pg baseline disk', { timeoutMs: 15_000, intervalMs: 20 })

    await docker(['stop', '-t', '10', postgres], { allowFailure: true, timeout: 20_000 })
    const stopped = (await docker(['inspect', '-f', '{{.State.Running}}', postgres])).stdout.trim() === 'false'
    const outageToken = `PG_OUTAGE_${Date.now()}`
    client.doc.transact(() => client.text.insert(0, `% ${outageToken}\n`))
    // No transport acknowledgement before the session check succeeds.
    await sleep(10000)
    const ackOk = !client.provider.hasUnsyncedChanges
    const alive = (await api(env, owner.jar, 'GET', '/health', { signal: AbortSignal.timeout(3000) })).status === 200
    const diskDuringOutage = await diskHas(project, 'main.tex', outageToken)
    await docker(['start', postgres])
    await waitPostgres(30_000)
    await pg.end().catch(() => {})
    pg = await openPg(env)
    await waitFor(async () => !client.provider.hasUnsyncedChanges && await dbHas(pg, docId, outageToken),
      'automatic recovery before any HTTP flush or new edit', { timeoutMs: 15000 })
    const dbAfterPgBackNoEdit = await dbHas(pg, docId, outageToken)
    const sources = await api(env, owner.jar, 'GET', `/projects/${project}/sources?include=tex`, { signal: AbortSignal.timeout(15_000) }).catch(() => undefined)
    if (sources) await sources.text().catch(() => {})
    await sleep(1000)
    const dbAfterFlush = await dbHas(pg, docId, outageToken)
    const afterToken = `PG_AFTER_${Date.now()}`
    client.doc.transact(() => client.text.insert(0, `% ${afterToken}\n`))
    let afterDisk = false
    try { afterDisk = await waitFor(() => diskHas(project, 'main.tex', afterToken), 'pg after recovery disk', { timeoutMs: 15_000, intervalMs: 20 }).then(() => true, () => false) } catch { /* */ }
    await sleep(3000)
    const afterDb = await dbHas(pg, docId, afterToken)
    report.scenarios.postgresOutage = {
      ackDuringOutage: ackOk, serverAliveWhilePgDown: alive, stopped, diskWrittenDuringOutage: diskDuringOutage,
      dbCaughtUpAutomatically: dbAfterPgBackNoEdit,
      dbCaughtUpAfterExplicitFlush: dbAfterFlush,
      newEditSaved: afterDisk && afterDb,
    }
    const expected = client.text.toString()
    const exact = expected === await storedDocText(pg, docId) && expected === (await readDiskFile(env, project, 'main.tex')).toString('utf8') &&
      expected === await readSource(env, owner.jar, project, 'main.tex')
    check('PostgreSQL outage defers authorization and resumes without losing or duplicating edits', stopped && alive && !ackOk && !diskDuringOutage && dbAfterPgBackNoEdit && dbAfterFlush && afterDisk && afterDb && exact, report.scenarios.postgresOutage)
    await client.close()
  } catch (err) {
    report.errors.push('postgres: ' + String((err as Error).stack ?? err))
    await docker(['start', postgres]).catch(() => {})
    await waitPostgres(30_000).catch(() => {})
    try { await pg.end().catch(() => {}); pg = await openPg(env) } catch { /* */ }
    await waitHealthy(env, 30_000).catch(() => {})
  }

  // ------------------------------------------- 5 read-only storage during save
  try {
    const project = await createProject(env, owner.jar, 'Fault readonly storage ' + Date.now(), { 'main.tex': makeText(16 * 1024) })
    const docId = await resolveDoc(env, owner.jar, project, 'main.tex')
    const client = await connectCollab(env, owner.cookie(), project, docId)
    await waitFor(() => (client.provider as any).unsyncedChanges === 0, 'ro initial ack', { timeoutMs: 10_000, intervalMs: 5 })
    const baseToken = `RO_BASE_${Date.now()}`
    client.doc.transact(() => client.text.insert(0, `% ${baseToken}\n`))
    await waitFor(() => diskHas(project, 'main.tex', baseToken), 'ro baseline disk', { timeoutMs: 15_000, intervalMs: 20 })
    // Make the project directory read-only inside the disposable server container.
    const chmodFail = await docker(['exec', '-u', '0', server, 'chmod', '-R', 'a-w', `/data/projects/${project}`], { allowFailure: true })
    const receipts: string[] = []
    client.provider.on('stateless', ({ payload }: { payload: string }) => receipts.push(payload))
    const failToken = `RO_FAIL_${Date.now()}`
    client.doc.transact(() => client.text.insert(0, `% ${failToken}\n`))
    await waitFor(() => (client.provider as any).unsyncedChanges === 0, 'ro failure edit ack', { timeoutMs: 10_000, intervalMs: 5 })
    client.provider.sendStateless('coltex/flush:97')
    await sleep(3500)
    const diskDuringFailure = await diskHas(project, 'main.tex', failToken)
    const dbDuringFailure = await dbHas(pg, docId, failToken)
    const savedStatusDuringFailure = receipts.includes('coltex/saved:97')
    const chmodRestore = await docker(['exec', '-u', '0', server, 'chmod', '-R', 'u+rwX', `/data/projects/${project}`], { allowFailure: true })
    await sleep(3500)
    const diskAfterRestoreNoEdit = await diskHas(project, 'main.tex', failToken)
    // A new edit must retry and persist the entire latest state (both tokens).
    const retryToken = `RO_RETRY_${Date.now()}`
    client.doc.transact(() => client.text.insert(0, `% ${retryToken}\n`))
    await waitFor(() => diskHas(project, 'main.tex', retryToken), 'ro retry disk', { timeoutMs: 15_000, intervalMs: 20 })
    await waitFor(() => dbHas(pg, docId, retryToken), 'ro retry db', { timeoutMs: 15_000, intervalMs: 20 })
    const retryHasBoth = (await diskHas(project, 'main.tex', failToken)) && (await dbHas(pg, docId, failToken))
    // Second trial: restore permissions, then graceful restart without any new edit.
    const gracefulToken = `RO_GRACEFUL_${Date.now()}`
    await docker(['exec', '-u', '0', server, 'chmod', '-R', 'a-w', `/data/projects/${project}`], { allowFailure: true })
    client.doc.transact(() => client.text.insert(0, `% ${gracefulToken}\n`))
    await waitFor(() => (client.provider as any).unsyncedChanges === 0, 'ro graceful edit ack', { timeoutMs: 10_000, intervalMs: 5 })
    await sleep(3000)
    const gracefulBeforeRestore = await diskHas(project, 'main.tex', gracefulToken)
    await docker(['exec', '-u', '0', server, 'chmod', '-R', 'u+rwX', `/data/projects/${project}`], { allowFailure: true })
    await docker(['stop', '-t', '15', server], { allowFailure: true, timeout: 30_000 })
    await restartServer(30_000)
    await sleep(1500)
    const gracefulAfterRestart = await diskHas(project, 'main.tex', gracefulToken)
    report.scenarios.readonlyStorage = {
      chmodFailExit: chmodFail.code, savedReceiptDuringFailure: savedStatusDuringFailure,
      diskDuringFailure, dbDuringFailure,
      autoRetryAfterRestoreWithoutEdit: diskAfterRestoreNoEdit,
      newEditRetriedLatestState: retryHasBoth,
      gracefulRestartAfterRestoreWithoutEdit: { beforeRestore: gracefulBeforeRestore, afterRestart: gracefulAfterRestart },
      chmodRestoreExit: chmodRestore.code,
    }
    if (diskDuringFailure) {
      report.scenarios.readonlyStorage.skipped = 'chmod ineffective on this mount'
      report.errors.push('Read-only storage was not exercised. Use a Linux volume and rerun.')
    }
    else check('read-only storage failure: acknowledged edit is retained in memory and recovers on retry/graceful restart', !savedStatusDuringFailure && receipts.includes('coltex/failed:97') && !diskDuringFailure && retryHasBoth && gracefulAfterRestart, report.scenarios.readonlyStorage)
    await client.close()
  } catch (err) {
    report.errors.push('readonly: ' + String((err as Error).stack ?? err))
    await docker(['exec', '-u', '0', server, 'chmod', '-R', 'u+rwX', '/data/projects'], { allowFailure: true }).catch(() => {})
    await restartServer(30_000).catch(() => {})
  }

  // ------------------------------------------- 6 Valkey down before/during compile
  try {
    const project = await createProject(env, owner.jar, 'Fault valkey compile ' + Date.now(), makeHeavyBiber())
    const baseline = await compileWithLog(owner.jar, project, undefined, 90_000)
    let queuedWhileDown: any = null
    await docker(['stop', '-t', '10', valkey], { allowFailure: true, timeout: 20_000 })
    const downStart = performance.now()
    try {
      const res = await api(env, owner.jar, 'POST', `/projects/${project}/compile`, { json: {}, signal: AbortSignal.timeout(15_000) })
      queuedWhileDown = { ok: res.ok, status: res.status, elapsedMs: round(performance.now() - downStart), body: (await res.text()).slice(0, 300) }
    } catch (err) {
      queuedWhileDown = { aborted: true, error: String(err), elapsedMs: round(performance.now() - downStart) }
    }
    await docker(['start', valkey], { allowFailure: true })
    await waitFor(async () => (await docker(['exec', valkey, 'sh', '-c', 'valkey-cli -a "$VALKEY_PASSWORD" --no-auth-warning ping'], { allowFailure: true })).stdout.includes('PONG'), 'valkey ready', { timeoutMs: 20_000, intervalMs: 200 })
    // Let any orphaned request settle, then verify a fresh compile works and uses latest content.
    await sleep(2500)
    const marker = 'VALKEY_RECOVERY_' + Date.now()
    await putFile(env, owner.jar, project, 'main.tex', String(makeHeavyBiber()['main.tex']).replace('\\end{document}', `\\typeout{${marker}}\n\\end{document}`))
    const recovered = await compileWithLog(owner.jar, project, marker, 90_000)
    // Stop Valkey while a heavy compile is in flight, then restart.
    const marker2 = 'VALKEY_DURING_' + Date.now()
    await putFile(env, owner.jar, project, 'main.tex', String(makeHeavyBiber()['main.tex']).replace('\\end{document}', `\\typeout{${marker2}}\n\\end{document}`))
    const duringPromise = compileWithLog(owner.jar, project, marker2, 90_000)
    let valkeyActive = false
    for (let i = 0; i < 120; i++) {
      try {
        const q = new Queue('compile', { connection: { host: '127.0.0.1', port: env.valkeyPort, password: env.valkeyPassword } })
        const active = await q.getActiveCount()
        await q.close()
        if (active > 0) { valkeyActive = true; break }
      } catch { /* retry */ }
      await sleep(25)
    }
    await docker(['stop', '-t', '10', valkey], { allowFailure: true, timeout: 20_000 })
    await sleep(1500)
    await docker(['start', valkey], { allowFailure: true })
    await waitFor(async () => (await docker(['exec', valkey, 'sh', '-c', 'valkey-cli -a "$VALKEY_PASSWORD" --no-auth-warning ping'], { allowFailure: true })).stdout.includes('PONG'), 'valkey ready 2', { timeoutMs: 20_000, intervalMs: 200 })
    const during = await duringPromise
    await sleep(2000)
    const after = await compileWithLog(owner.jar, project, undefined, 90_000)
    let counts: any = null
    try {
      const q = new Queue('compile', { connection: { host: '127.0.0.1', port: env.valkeyPort, password: env.valkeyPassword } })
      counts = await q.getJobCounts('waiting', 'active', 'completed', 'failed', 'delayed')
      await q.close()
    } catch (err) { counts = { error: String(err) } }
    report.scenarios.valkey = { valkeyActive, baseline, queuedWhileDown, recovered, stoppedDuringCompile: during, after, queueCounts: counts }
    check('Valkey outage recovers: fresh compile succeeds and queue has no permanent blockage', valkeyActive && counts?.waiting === 0 && counts.active === 0 && counts.delayed === 0 && queuedWhileDown.status === 503 && queuedWhileDown.elapsedMs < 10000 && baseline.ok && recovered.ok && recovered.status === 'success' && recovered.logHasMarker === true && after.ok && after.status === 'success', report.scenarios.valkey)
  } catch (err) {
    report.errors.push('valkey: ' + String((err as Error).stack ?? err))
    await docker(['start', valkey]).catch(() => {})
    await sleep(2000)
  }

  // --------------------------------------------- 7 Compiler killed mid-build
  try {
    const project = await createProject(env, owner.jar, 'Fault compiler kill ' + Date.now(), makeHeavyBiber())
    const baseline = await compileWithLog(owner.jar, project, undefined, 90_000)
    const marker = 'COMPILER_KILLED_' + Date.now()
    await putFile(env, owner.jar, project, 'main.tex', String(makeHeavyBiber()['main.tex']).replace('\\end{document}', `\\typeout{${marker}}\n\\end{document}`))
    const killedPromise = compileWithLog(owner.jar, project, marker, 85_000)
    let compilerActive = false
    for (let i = 0; i < 100; i++) {
      try {
        const q = new Queue('compile', { connection: { host: '127.0.0.1', port: env.valkeyPort, password: env.valkeyPassword } })
        const active = await q.getActiveCount()
        await q.close()
        if (active > 0) { compilerActive = true; break }
      } catch { /* retry */ }
      await sleep(30)
    }
    const restartedCompiler = await crashContainer(compiler)
    const restartStart = performance.now()
    let compilerRestarted = true
    try { await waitContainerUp(compiler, 15_000) } catch { compilerRestarted = false }
    if (!compilerRestarted) { await docker(['start', compiler]).catch(() => {}); await waitContainerUp(compiler, 15_000).catch(() => {}) }
    const compilerUpMs = round(performance.now() - restartStart)
    const killed = await killedPromise
    await sleep(2000)
    const marker2 = 'COMPILER_AFTER_' + Date.now()
    await putFile(env, owner.jar, project, 'main.tex', String(makeHeavyBiber()['main.tex']).replace('\\end{document}', `\\typeout{${marker2}}\n\\end{document}`))
    const after = await compileWithLog(owner.jar, project, marker2, 90_000)
    let counts: any = null
    try {
      const q = new Queue('compile', { connection: { host: '127.0.0.1', port: env.valkeyPort, password: env.valkeyPassword } })
      counts = await q.getJobCounts('waiting', 'active', 'completed', 'failed', 'delayed')
      await q.close()
    } catch (err) { counts = { error: String(err) } }
    const ps = await docker(['exec', compiler, 'sh', '-c', 'ps -eo pid,ppid,user,comm,args | head -30'], { allowFailure: true })
    report.scenarios.compilerKill = { compilerActive, baseline, killed, restartedCompiler, compilerUpMs, after, queueCounts: counts, processesAfter: ps.stdout.split('\n').slice(0, 20) }
    check('Compiler killed mid-build: request resolves, worker restarts, next compile succeeds', compilerActive && restartedCompiler && compilerRestarted && counts?.waiting === 0 && counts.active === 0 && counts.delayed === 0 && baseline.ok && killed.status === 'success' && killed.logHasMarker === true && killed.elapsedMs < 55_000 && after.ok && after.status === 'success' && Boolean(after.logHasMarker === true), report.scenarios.compilerKill)
  } catch (err) {
    report.errors.push('compiler kill: ' + String((err as Error).stack ?? err))
    await docker(['start', compiler]).catch(() => {})
  }

  // The dedicated snapshot fixture requires an interrupted request and checks the retry.
  await pg.end().catch(() => {})
  report.finishedAt = new Date().toISOString()
  report.ok = report.errors.length === 0 && report.checks.every((c: any) => c.ok)
  await fs.writeFile(outFile, JSON.stringify(report, null, 2))
  console.log(JSON.stringify({ ok: report.ok, outFile, checks: report.checks.length, failed: report.checks.filter((c: any) => !c.ok).map((c: any) => c.name), errors: report.errors.length }))
  setTimeout(() => process.exit(report.ok ? 0 : 1), 50).unref()
  process.exit(report.ok ? 0 : 1)
}

await main()
