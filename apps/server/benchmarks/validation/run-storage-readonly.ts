// A real read-only project mount, independent of host chmod semantics.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { api, compose, connectCollab, containerName, createProject, docker, openPg, parseFlags,
  readDiskFile, resolveDoc, setupAdmin, storedDocText, valEnv, waitFor, waitHealthy } from './lib.ts'

const { flags } = parseFlags()
const dataDir = await fs.mkdtemp('/tmp/coltex-validation-ro-')
const env = valEnv({ project: 'coltex-validation-ro-' + randomBytes(6).toString('hex'),
  dataDir, httpPort: 3804, pgPort: 5450, valkeyPort: 6400 })
const extraFiles = [path.resolve('apps/server/benchmarks/validation/compose-storage-readonly.yml')]
const checks: string[] = []
const report = { ok: false, checks, error: '' }
let client: Awaited<ReturnType<typeof connectCollab>> | undefined
let pg: Awaited<ReturnType<typeof openPg>> | undefined
async function remount(readonly: boolean, entireVolume = false) {
  const override = path.join(dataDir, 'whole-volume.yml')
  if (entireVolume) await fs.writeFile(override, 'services:\n  server:\n    volumes:\n      - ${VAL_DATA_DIR:?}/data:/data:ro\n')
  await compose(env, ['up', '-d', '--no-build', '--no-deps', '--force-recreate', 'server'], { extraFiles: entireVolume ? [override] : readonly ? extraFiles : [] })
  await waitHealthy(env, 60_000)
  const mounts = JSON.parse((await docker(['inspect', '-f', '{{json .Mounts}}', containerName(env, 'server')])).stdout)
  const projects = mounts.find((m: { Destination: string }) => m.Destination === (entireVolume ? '/data' : '/data/projects'))
  assert.equal(projects?.RW === false, readonly)
}

try {
  for (const folder of ['data', 'data/projects', 'data/outputs']) {
    await fs.mkdir(path.join(dataDir, folder))
    await fs.chmod(path.join(dataDir, folder), 0o777)
  }
  await compose(env, ['up', '-d', '--no-build'])
  await waitHealthy(env, 60_000)
  const owner = await setupAdmin(env)
  const base = 'Original source\n'
  const project = await createProject(env, owner.jar, 'Read-only recovery', { 'main.tex': base })
  const docId = await resolveDoc(env, owner.jar, project, 'main.tex')
  const disk = async () => (await readDiskFile(env, project, 'main.tex')).toString()
  pg = await openPg(env)
  const stored = () => storedDocText(pg!, docId)
  client = await connectCollab(env, owner.cookie(), project, docId)
  await waitFor(async () => await stored() === base, 'baseline persisted')
  await client.close()
  client = undefined
  await remount(true)
  const res = await api(env, owner.jar, 'PUT', '/projects/' + project + '/files/blocked.tex',
    { body: 'blocked', headers: { 'content-type': 'text/plain' } })
  assert.equal(res.status, 503)
  assert.equal((await res.json() as any).error, 'Storage is read-only')
  assert.equal((await api(env, owner.jar, 'GET', '/projects/' + project + '/files/blocked.tex')).status, 404)
  checks.push('Read-only mount rejects new files without partial writes')
  assert.equal((await api(env, owner.jar, 'DELETE', '/projects/' + project)).status, 503)
  assert.equal((await api(env, owner.jar, 'GET', '/projects/' + project)).status, 200)
  checks.push('Read-only deletion preserves the project and membership')
  client = await connectCollab(env, owner.cookie(), project, docId)
  const replies: string[] = []
  client.provider.on('stateless', ({ payload }: { payload: string }) => replies.push(payload))
  const prefix = 'Pending 文稿\n'
  client.text.insert(0, prefix)
  await waitFor(() => !client!.provider.hasUnsyncedChanges, 'transport ack')
  client.provider.sendStateless('coltex/flush:42')
  await waitFor(() => replies.includes('coltex/storage-readonly:42'), 'read-only notification')
  assert.ok(replies.includes('coltex/failed:42'))
  assert.equal(await disk(), base)
  assert.equal(await stored(), base)
  assert.equal(client.text.toString(), prefix + base)
  await client.close()
  client = undefined
  assert.ok(!replies.includes('coltex/saved:42'))
  checks.push('Failed receipt leaves both committed copies intact')
  await remount(true)
  assert.equal(await disk(), base)
  assert.equal(await stored(), base)
  checks.push('Server restarts with a blocked journal on the read-only mount')
  await compose(env, ['stop', 'server'])
  const journal = path.join(dataDir, 'data/pending-saves')
  const batch = path.join(journal, project + '-review.pending')
  const entry = project + '-' + docId + '.pending'
  const orphan = 'aaaa22223333-abcde12345678901.pending'
  await fs.mkdir(batch, { mode: 0o777 })
  await fs.chmod(batch, 0o777)
  await fs.copyFile(path.join(journal, entry), path.join(journal, orphan))
  await fs.rename(path.join(journal, entry), path.join(batch, entry))
  await remount(true, true)
  await fs.access(path.join(batch, entry))
  await fs.access(path.join(journal, orphan))
  assert.equal(await disk(), base)
  assert.equal(await stored(), base)
  assert.equal((await api(env, owner.jar, 'GET', '/projects')).status, 200)
  checks.push('Read-only data volume defers orphan isolation, batch expansion and PID writes')
  await remount(false)
  assert.ok((await fs.readdir(journal)).some(name => name.startsWith('orphan-')))
  await waitFor(async () => await disk() === prefix + base && await stored() === prefix + base, 'journal replay')
  client = await connectCollab(env, owner.cookie(), project, docId)
  assert.equal(client.text.toString(), prefix + base)
  client.text.insert(0, 'Next edit\n')
  await waitFor(() => !client!.provider.hasUnsyncedChanges, 'new edit ack')
  client.provider.sendStateless('coltex/flush:43')
  const final = 'Next edit\n' + prefix + base
  await waitFor(async () => await disk() === final && await stored() === final, 'post-recovery persistence')
  checks.push('Writable restart replays exactly once and accepts new edits')
  report.ok = true
} catch (err) {
  report.error = String(err)
  process.exitCode = 1
} finally {
  await client?.close().catch(() => {})
  await pg?.end().catch(() => {})
  console.log(JSON.stringify(report))
  await fs.writeFile(flags.out ?? '/tmp/coltex-storage-readonly.json', JSON.stringify(report, null, 2))
  await compose(env, ['down', '-v'], { timeout: 90_000 })
  await fs.rm(dataDir, { recursive: true, force: true })
}
