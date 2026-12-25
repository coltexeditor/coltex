// Local storage full/ENOSPC and recovery test with a disposable 8 MiB tmpfs
// volume for project storage on the validation server container only.
import fs from 'node:fs/promises'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { api, compose, connectCollab, containerName, createProject, docker, getFile, json, openPg, storedDocText, parseFlags, putFile, round, setupAdmin, sleep, valEnv, waitFor, waitHealthy } from './lib.ts'

const { flags } = parseFlags()
const env = valEnv({ project: 'coltex-storage-full-' + randomBytes(6).toString('hex'), dataDir: await fs.mkdtemp('/tmp/coltex-storage-full-'), httpPort: 3803, pgPort: 5449, valkeyPort: 6399 })
const override = path.resolve('apps/server/benchmarks/validation/compose-storage-tmpfs.yml')
const outFile = flags.out ?? '/tmp/coltex-validation-storage-full.json'
const report: any = { startedAt: new Date().toISOString(), checks: [], sections: {}, errors: [] }
const check = (name: string, ok: boolean, detail: any = {}) => { report.checks.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${JSON.stringify(detail).slice(0, 1000)}`) }
async function main() {
  const opts = { extraFiles: [override] }
  try {
    for (const p of [env.dataDir, path.join(env.dataDir, 'data'), path.join(env.dataDir, 'data', 'outputs')]) { await fs.mkdir(p, { recursive: true }); await fs.chmod(p, 0o777) }
    await compose(env, ['up', '-d', '--no-build'], { ...opts, timeout: 120_000 })
    await waitHealthy(env, 90_000)
    const admin = await setupAdmin(env)
    const projectId = await createProject(env, admin.jar, 'StorageFull ' + Date.now(), { 'main.tex': 'base content\n' })
    const docId = (await json<any>(env, admin.jar, 'GET', `/projects/${projectId}/docs/resolve?path=main.tex`)).docId
    const disposable = await createProject(env, admin.jar, 'Reclaim space', { 'main.tex': 'discard me' })
    const disposableDoc = (await json<any>(env, admin.jar, 'GET', `/projects/${disposable}/docs/resolve?path=main.tex`)).docId
    // Upload 1 MiB files until ENOSPC is observed.
    const uploads: Array<{ file: string; status: number; body: string }> = []
    let firstFailure = -1
    for (let i = 0; i < 12; i++) {
      const name = `big-${i}.bin`
      const res = await api(env, admin.jar, 'PUT', `/projects/${projectId}/files/${name}`, { body: Buffer.alloc(1024 * 1024, i + 1), headers: { 'content-type': 'application/octet-stream' } })
      const body = await res.text()
      uploads.push({ file: name, status: res.status, body: body.slice(0, 180) })
      if (!res.ok && firstFailure < 0) { firstFailure = i; break }
    }
    // Failed atomic writes now clean their staging files. Fill the remaining
    // blocks only after verifying the dedicated tiny tmpfs mount.
    const server = containerName(env, 'server')
    await docker(['exec', server, 'sh', '-ec',
      'test "$(stat -f -c %T /data/projects)" = tmpfs; test "$(df -k /data/projects | tail -1 | awk \'{print $2}\')" -le 8192; dd if=/dev/zero of=/data/projects/fixture.fill bs=4096 count=2048 2>/dev/null || true'])
    const discard = await connectCollab(env, admin.cookie(), disposable, disposableDoc)
    try {
      const messages: string[] = []
      discard.provider.on('stateless', ({ payload }: { payload: string }) => messages.push(payload))
      discard.text.insert(0, 'pending')
      await waitFor(() => !discard.provider.hasUnsyncedChanges, 'pending edit transport')
      discard.provider.sendStateless('coltex/flush:40')
      await waitFor(() => messages.includes('coltex/storage-full:40'), 'pending save blocked by ENOSPC')
      const deleted = await api(env, admin.jar, 'DELETE', '/projects/' + disposable)
      const missing = await api(env, admin.jar, 'GET', '/projects/' + disposable)
      check('owner can delete a project with a blocked save', deleted.status === 204 && missing.status === 404)
    } finally { await discard.close() }
    await docker(['exec', server, 'sh', '-ec',
      'test "$(stat -f -c %T /data/projects)" = tmpfs; dd if=/dev/zero of=/data/projects/refill bs=4096 count=256 2>/dev/null || true'])
    const healthAfterFull = await api(env, admin.jar, 'GET', '/health')
    // Collaborative edit while storage is full: ack happens, disk/DB cannot save.
    const client = await connectCollab(env, admin.cookie(), projectId, docId)
    await waitFor(() => (client.provider as any).unsyncedChanges === 0, 'full disk initial sync', { timeoutMs: 10_000, intervalMs: 5 })
    const before = await readFileSafe(env, admin.jar, projectId, 'main.tex')
    const replies: string[] = []
    client.provider.on('stateless', ({ payload }: { payload: string }) => replies.push(payload))
    const token1 = `DISK_FULL_1_${Date.now()}`
    client.doc.transact(() => client.text.insert(0, `% ${token1}\n`))
    await waitFor(() => (client.provider as any).unsyncedChanges === 0, 'full disk edit ack', { timeoutMs: 10_000, intervalMs: 5 })
    client.provider.sendStateless('coltex/flush:41')
    await waitFor(() => replies.includes('coltex/failed:41'), 'failure delivered to editing client', { timeoutMs: 5000, intervalMs: 10 })
    const dfDuring = (await docker(['exec', containerName(env, 'server'), 'sh', '-c', `df -k /data/projects; ls -la /data/projects/${projectId}`], { allowFailure: true })).stdout
    const diskDuringFull = await readFileSafe(env, admin.jar, projectId, 'main.tex')
    // Free space via API delete of a large file, without editing again.
    const falseSuccess = replies.includes('coltex/saved:41')
    const delRes = await api(env, admin.jar, 'DELETE', `/projects/${projectId}/files/${uploads[0]!.file}`)
    const delBody = await delRes.text()
    const dfAfterDelete = (await docker(['exec', containerName(env, 'server'), 'sh', '-c', `df -k /data/projects; ls -la /data/projects/${projectId}`], { allowFailure: true })).stdout
    await waitFor(() => replies.includes('coltex/saved:41'), 'retry after space freed', { timeoutMs: 12000, intervalMs: 20 })
    await client.close()
    const pg = await openPg(env)
    const stored = await storedDocText(pg, docId)
    await pg.end()
    const expected = '% ' + token1 + '\n' + before
    const exact = await readFileSafe(env, admin.jar, projectId, 'main.tex') === expected && stored === expected
    const healthAfterRecovery = await api(env, admin.jar, 'GET', '/health')
    const logs = await docker(['logs', '--tail', '100', containerName(env, 'server')], { allowFailure: true })
    const allLogs = (logs.stdout + logs.stderr).split('\n').slice(-120)
    const errorLogs = allLogs.filter(l => /ENOSPC|no space|Error|error|persist|store/i.test(l)).slice(-12)
    report.sections = {
      firstFailureIndex: firstFailure, uploads, serverHealthyWhileFull: healthAfterFull.ok,
      dfDuring, dfAfterDelete,
      duringFull: { ackReceived: true, beforeLength: before.length, diskUnchanged: diskDuringFull === before, diskHasToken1: diskDuringFull.includes(token1) },
      recovery: {
        deleteAttemptWhileDocOpen: { status: delRes.status, body: delBody.slice(0, 200) },
        exact, falseSuccess, replies, serverHealthyAfter: healthAfterRecovery.ok,
      },
      errorLogs,
      allLogs: flags.verbose === 'true' ? allLogs : undefined,
    }
    check('isolated ENOSPC reported without leaking temporary files', firstFailure >= 0 && uploads[firstFailure]!.status === 507 &&
      healthAfterFull.ok && dfDuring.includes('100%') && !dfDuring.includes('.coltex-tmp'), { firstFailure, dfDuring })
    check('failed save retries after unrelated delete without restarting or retyping', diskDuringFull === before && !falseSuccess && replies.includes('coltex/storage-full:41') &&
      delRes.status === 204 && exact && healthAfterRecovery.ok, report.sections.recovery)
  } catch (err) { report.errors.push(String((err as Error).stack ?? err)); console.error('ERROR', err) }
  finally {
    await compose(env, ['down', '-v', '--remove-orphans'], { allowFailure: true, ...opts, timeout: 90_000 }).catch(() => {})
    await fs.rm(env.dataDir, { recursive: true, force: true }).catch(() => {})
    report.finishedAt = new Date().toISOString(); report.ok = report.errors.length === 0 && report.checks.every((c: any) => c.ok)
    await fs.writeFile(outFile, JSON.stringify(report, null, 2))
    console.log(JSON.stringify({ ok: report.ok, outFile, checks: report.checks.length, failed: report.checks.filter((c: any) => !c.ok).map((c: any) => c.name), errors: report.errors.length }))
    setTimeout(() => process.exit(report.ok ? 0 : 1), 50).unref()
    process.exit(report.ok ? 0 : 1)
  }
}
async function readFileSafe(env: any, jar: any, projectId: string, file: string) {
  const res = await getFile(env, jar, projectId, file)
  return res.ok ? res.text() : ''
}
await main()
