// Real backup -> restore -> verification drill on disposable validation stacks.
// Uses the product WebDAV backup API, encrypted/plain archives, the product
// restore CLI into fresh stacks, plus S3-compatible storage and Git bridge.
import fs from 'node:fs/promises'
import { readArchive } from '../../src/backup/archive.ts'
import path from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import * as Y from 'yjs'
import { applyTrackedEdits, relPos, TEXT_KEY } from '@coltex/review'
import {
  addMember, api, compile, compose, connectCollab, containerName, createProject, createCommentFromDoc, docker,
  openPg, readDiskFile, storedDocText, makeZip, verifyCompile, getFile, historyVersions, inviteUser, json, newJar, parseFlags, putFile, round, readSource, resolveDoc,
  setupAdmin, signIn, sleep, valEnv, waitFor, waitHealthy,
} from './lib.ts'
import { watchReceipt } from './soak-probes.ts'
import { startValidationWebDav } from './fake-webdav.ts'
import { startValidationS3 } from './fake-s3.ts'

const execFileAsync = promisify(execFile)
const { flags } = parseFlags()
const sourceEnv = valEnv()
const targetEnv = valEnv({
  project: flags['target-project'] ?? 'coltex-validation-restore',
  httpPort: Number(flags['target-port'] ?? 3793),
  pgPort: Number(flags['target-pg-port'] ?? 5441),
  valkeyPort: Number(flags['target-valkey-port'] ?? 6391),
  dataDir: flags['target-data-dir'] ?? '/tmp/coltex-validation-restore',
})
const outFile = flags.out ?? '/tmp/coltex-validation-backup-restore.json'
const report: any = {
  source: { base: sourceEnv.base, project: sourceEnv.project }, target: { base: targetEnv.base, project: targetEnv.project },
  startedAt: new Date().toISOString(), checks: [], sections: {}, errors: [],
}
const check = (name: string, ok: boolean, detail: any = {}) => {
  report.checks.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${JSON.stringify(detail).slice(0, 1200)}`)
}

async function ensureUser(admin: any, email: string, password: string, name: string) {
  const list = await json<any[]>(sourceEnv, admin.jar, 'GET', '/admin/users')
  if (list.some(u => u.email.toLowerCase() === email.toLowerCase())) return signIn(sourceEnv, email, password)
  return inviteUser(sourceEnv, admin, email, password, { name })
}

async function resetTarget(env: ReturnType<typeof valEnv>, extraEnv: Record<string, string> = {}) {
  await compose(env, ['down', '-v', '--remove-orphans'], { allowFailure: true, env: extraEnv, timeout: 90_000 })
  await fs.rm(env.dataDir, { recursive: true, force: true })
  await fs.mkdir(path.join(env.dataDir, 'data', 'projects'), { recursive: true })
  await fs.mkdir(path.join(env.dataDir, 'data', 'outputs'), { recursive: true })
  await fs.chmod(env.dataDir, 0o777)
  await fs.chmod(path.join(env.dataDir, 'data'), 0o777)
  await fs.chmod(path.join(env.dataDir, 'data', 'projects'), 0o777)
  await fs.chmod(path.join(env.dataDir, 'data', 'outputs'), 0o777)
  await compose(env, ['up', '-d', '--no-build'], { env: extraEnv, timeout: 120_000 })
  await waitHealthy(env, 60_000)
  // Stop the server before restore, as documented.
  await docker(['stop', '-t', '20', containerName(env, 'server')], { allowFailure: true, timeout: 30_000 })
}

async function restoreCli(env: ReturnType<typeof valEnv>, fileName: string, extraEnv: Record<string, string> = {}, password?: string) {
  const args = ['run', '--rm', '--no-deps', '-T']
  if (password) args.push('-e', `COLTEX_BACKUP_PASSWORD=${password}`)
  args.push('server', 'node', 'src/cli.ts', 'restore', `/data/${fileName}`)
  const started = performance.now()
  const res = await compose(env, args, { allowFailure: true, env: extraEnv, timeout: 180_000 })
  return { code: res.code, stdout: res.stdout, stderr: res.stderr, elapsedMs: round(performance.now() - started) }
}

async function startTarget(env: ReturnType<typeof valEnv>, extraEnv: Record<string, string> = {}) {
  const started = performance.now()
  await compose(env, ['start', 'server'], { env: extraEnv, timeout: 60_000 })
  await waitHealthy(env, 60_000)
  return round(performance.now() - started)
}

async function main() {
  const bindAddress = process.env.VAL_FIXTURE_BIND
  const dav = await startValidationWebDav({ username: 'alice', password: 'app-password', bindAddress })
  const s3 = await startValidationS3('coltex', 0, bindAddress)
  const scratch = await fs.mkdtemp('/tmp/coltex-validation-backup-')
  const gitDir = path.join(scratch, 'git')
  let sourceAdmin: any
  try {
    await waitHealthy(sourceEnv)
    sourceAdmin = await setupAdmin(sourceEnv)
    const runId = Date.now()
    const owner = await ensureUser(sourceAdmin, `owner+${runId}@validation.test`, 'Correct-horse-2', 'Owner')
    const editor = await ensureUser(sourceAdmin, `editor+${runId}@validation.test`, 'Correct-horse-3', 'Editor')
    const reviewer = await ensureUser(sourceAdmin, `reviewer+${runId}@validation.test`, 'Correct-horse-4', 'Reviewer')
    const viewer = await ensureUser(sourceAdmin, `viewer+${runId}@validation.test`, 'Correct-horse-5', 'Viewer')
    const outsider = await ensureUser(sourceAdmin, `outsider+${runId}@validation.test`, 'Correct-horse-6', 'Outsider')

    // ---------------------------------------------------------- source data
    const article = `\\documentclass{article}
\\begin{document}
\\section{Backup}
Original backup content.
\\end{document}
`
    const projectId = await createProject(sourceEnv, owner.jar, 'BackupReliability ' + Date.now(), {
      'main.tex': article,
      'chapters/ch1.tex': 'Chapter one synthetic content.\n',
      'fig.bin': Buffer.from([0, 1, 2, 3, 254, 255, 0, 10, 13, 128]),
    })
    await api(sourceEnv, owner.jar, 'POST', `/projects/${projectId}/folders`, { json: { path: 'empty-dir' } })
    await json(sourceEnv, owner.jar, 'PATCH', `/projects/${projectId}`, { engine: 'xelatex', autoRoot: false, rootFile: 'main.tex' })
    await addMember(sourceEnv, owner, projectId, editor, 'editor')
    await addMember(sourceEnv, owner, projectId, reviewer, 'reviewer')
    await addMember(sourceEnv, owner, projectId, viewer, 'viewer')
    // History versions and label.
    await putFile(sourceEnv, owner.jar, projectId, 'main.tex', article.replace('Original backup content.', 'Version one content.'))
    const v1 = await json<any>(sourceEnv, owner.jar, 'POST', `/projects/${projectId}/history/commit`, { message: 'Version one' })
    await putFile(sourceEnv, owner.jar, projectId, 'main.tex', article.replace('Original backup content.', 'Version two content.'))
    const v2 = await json<any>(sourceEnv, owner.jar, 'POST', `/projects/${projectId}/history/commit`, { message: 'Version two' })
    const label = await json<any>(sourceEnv, owner.jar, 'POST', `/projects/${projectId}/history/labels`, { name: 'release-v2', versionId: v2.versionId })
    // Comments, messages, tracked changes.
    const docId = await resolveDoc(sourceEnv, owner.jar, projectId, 'main.tex')
    const ownerDoc = await connectCollab(sourceEnv, owner.cookie(), projectId, docId)
    await waitFor(() => (ownerDoc.provider as any).unsyncedChanges === 0, 'source doc ack', { timeoutMs: 10_000, intervalMs: 5 })
    const thread = await createCommentFromDoc(sourceEnv, owner.jar, projectId, docId, 'Backup validation comment', 0, 12, ownerDoc.doc)
    await json(sourceEnv, viewer.jar, 'POST', `/projects/${projectId}/review/threads/${thread.id}/messages`, { content: 'Viewer reply in thread' })
    const reviewerDoc = await connectCollab(sourceEnv, reviewer.cookie(), projectId, docId)
    await waitFor(() => (reviewerDoc.provider as any).unsyncedChanges === 0, 'reviewer doc ack', { timeoutMs: 10_000, intervalMs: 5 })
    const insertAt = ownerDoc.text.toString().lastIndexOf('\\end{document}')
    applyTrackedEdits(reviewerDoc.doc, [{ fromA: insertAt, toA: insertAt, insert: '\nREVIEWEDBACKUPEDIT\n' }], reviewer.id, Date.now())
    await waitFor(() => (reviewerDoc.provider as any).unsyncedChanges === 0, 'reviewer edit ack', { timeoutMs: 10_000, intervalMs: 5 })
    // Project chat.
    const chat1 = await json<any>(sourceEnv, owner.jar, 'POST', `/projects/${projectId}/chat`, { content: 'Chat before backup' })
    await json(sourceEnv, editor.jar, 'POST', `/projects/${projectId}/chat`, { content: 'Editor chat reply' })
    // Git bridge repository: create token, clone and push one commit.
    const gitToken = await json<any>(sourceEnv, owner.jar, 'POST', '/me/git-tokens', { name: 'validation', uses: ['git'], projectIds: [projectId] })
    const sourceGitUrl = `http://git:${gitToken.token}@127.0.0.1:${sourceEnv.httpPort}/api/git/${projectId}.git`
    let gitCloneOk = false
    let gitPushOk = false
    let gitError = ''
    try {
      await execFileAsync('git', ['clone', '--quiet', sourceGitUrl, gitDir], { timeout: 60_000 })
      gitCloneOk = true
      await fs.writeFile(path.join(gitDir, 'from-bridge.txt'), 'Pushed through Git bridge before backup.\n')
      await execFileAsync('git', ['-C', gitDir, 'add', 'from-bridge.txt'])
      await execFileAsync('git', ['-C', gitDir, '-c', 'user.name=Validation', '-c', 'user.email=validation@test', 'commit', '-m', 'bridge commit'], { timeout: 60_000 })
      await execFileAsync('git', ['-C', gitDir, 'push', 'origin', 'HEAD:main'], { timeout: 60_000 })
      gitPushOk = true
    } catch (err) {
      gitError = String((err as any).stderr ?? (err as Error).message).slice(0, 600)
    }
    const treeAfterPush = await json<any>(sourceEnv, owner.jar, 'GET', `/projects/${projectId}`)
    const bridgeFilePresent = treeAfterPush.files?.some((f: any) => f.path === 'from-bridge.txt')
    // Final commit so history includes bridge-pushed content and reviewer changes.
    const vFinal = await json<any>(sourceEnv, owner.jar, 'POST', `/projects/${projectId}/history/commit`, { message: 'Final before backup' })
    await ownerDoc.close(); await reviewerDoc.close()
    const sourceReview = await json<any>(sourceEnv, owner.jar, 'GET', `/projects/${projectId}/review`)
    report.sections.sourceSeed = {
      projectId, v1: v1.versionId, v2: v2.versionId, vFinal: vFinal.versionId, label: label.name, threadId: thread.id, chatId: chat1.id,
      gitCloneOk, gitPushOk, bridgeFilePresent, gitError, reviewThreads: sourceReview.threads.length, reviewChanges: sourceReview.changes.length,
      filesBeforeBackup: treeAfterPush.files?.map((f: any) => f.path), folders: treeAfterPush.folders,
    }

    // -------------------------------------------------------------- configure
    const backupUrl = `${dav.containerUrl}/backups/`
    await json(sourceEnv, sourceAdmin.jar, 'PUT', '/admin/backup', {
      url: backupUrl, username: 'alice', password: 'app-password', schedule: 'daily', hour: 3, timeZone: 'UTC', keep: 2,
    })
    const testConn = await api(sourceEnv, sourceAdmin.jar, 'POST', '/admin/backup/test', { json: {} })
    const testBody = await testConn.text()
    report.sections.webdavConnection = { ok: testConn.ok, status: testConn.status, body: testBody.slice(0, 300), url: backupUrl }
    check('WebDAV connection test reaches host fixture from validation container', testConn.ok, report.sections.webdavConnection)
    dav.files.set('/backups/notes.txt', Buffer.from('keep this unrelated file'))
    const backupState0 = await json<any>(sourceEnv, sourceAdmin.jar, 'GET', '/admin/backup')
    report.sections.schedule = { nextRun: backupState0.nextRun, config: backupState0.config, storage: backupState0.storage }

    const runBackup = async (label: string) => {
      const started = performance.now()
      // Run status is visible before archive cleanup and advisory unlock.
      // Retry only the explicit pre-admission conflict, never a started run.
      let startBody: any
      for (;;) {
        const res = await api(sourceEnv, sourceAdmin.jar, 'POST', '/admin/backup/run')
        startBody = await res.json().catch(() => ({}))
        if (res.ok) break
        if (res.status === 409 && startBody.error === 'A backup is already running' && performance.now() - started < 10000) {
          await sleep(150)
          continue
        }
        return { ok: false, status: 'request-failed', httpStatus: res.status, error: JSON.stringify(startBody), elapsedMs: round(performance.now() - started) }
      }
      let run: any = null
      const deadline = Date.now() + (label === 'encrypted' && flags.large === 'true' ? 180_000 : 60_000)
      while (Date.now() < deadline) {
        const st = await json<any>(sourceEnv, sourceAdmin.jar, 'GET', '/admin/backup')
        run = st.runs.find((r: any) => r.id === startBody.id)
        if (run && run.status !== 'running') break
        await sleep(100)
      }
      return { ...(run ?? {}), requestOk: true, elapsedMs: round(performance.now() - started) }
    }

    // Plain backup while an editor is actively typing (backup flushes the live doc).
    const editClient = await connectCollab(sourceEnv, editor.cookie(), projectId, docId)
    await waitFor(() => (editClient.provider as any).unsyncedChanges === 0, 'backup editor initial ack', { timeoutMs: 10_000, intervalMs: 5 })
    let editing = true
    let editCount = 0
    const editTokens: string[] = []
    // Ensure at least one edit is acknowledged before the backup request starts.
    const firstToken = `DURING_BACKUP_${editCount++}_${Date.now()}`
    editTokens.push(firstToken)
    editClient.doc.transact(() => editClient.text.insert(0, `% ${firstToken}\n`))
    await waitFor(() => (editClient.provider as any).unsyncedChanges === 0, 'backup editor first edit ack', { timeoutMs: 10_000, intervalMs: 5 })
    const editorLoop = (async () => {
      while (editing) {
        await sleep(60)
        if (!editing) break
        const tok = `DURING_BACKUP_${editCount++}_${Date.now()}`
        editTokens.push(tok)
        editClient.doc.transact(() => editClient.text.insert(0, `% ${tok}\n`))
      }
    })()
    const plainRun = await runBackup('plain')
    editing = false
    await editorLoop
    await waitFor(() => (editClient.provider as any).unsyncedChanges === 0, 'backup editor final ack', { timeoutMs: 10_000, intervalMs: 5 }).catch(() => {})
    await editClient.close()
    // Get the uploaded plain archive from the WebDAV fixture.
    const plainFile = plainRun.file
    const plainBytes = plainFile ? dav.files.get(`/backups/${plainFile}`) : undefined
    report.sections.plainBackup = { run: plainRun, editsDuringBackup: editCount, fileBytes: plainBytes?.length ?? 0, sha256: plainBytes ? createHash('sha256').update(plainBytes).digest('hex') : null, labels: editTokens.slice(0, 3) }
    check('plain backup succeeds during active editing', plainRun.status === 'success' && !!plainBytes && plainBytes.length > 0, { status: plainRun.status, bytes: plainBytes?.length, elapsedMs: plainRun.elapsedMs })
    if (!plainBytes || !plainFile) throw new Error('plain backup did not produce a remote archive')
    // Store the plain backup in a stable host path and target data dir for restore.
    const plainHostPath = path.join(scratch, 'plain.zip')
    await fs.writeFile(plainHostPath, plainBytes, { mode: 0o600 })
    // Inspect the archive BEFORE any restore-time reconciliation can hide a torn snapshot.
    const zip = await readArchive(plainHostPath)
    const saved = new Y.Doc()
    let archivedText = ''
    try {
      archivedText = (await zip.read('projects/' + projectId + '/main.tex')).toString()
      const sql = (await zip.read('database.sql')).toString()
      const rows = sql.split('COPY public.project_docs (')[1]?.split('\\.\n')[0]?.split('\n')
      const row = rows?.map(r => r.split('\t')).find(cols => cols.includes(docId) && cols.includes(projectId))
      const hex = row?.find(col => col.startsWith('\\\\x'))?.slice(3)
      if (!hex) throw new Error('Missing project_docs state in SQL backup')
      Y.applyUpdate(saved, Buffer.from(hex, 'hex'))
      const dbText = saved.getText(TEXT_KEY).toString()
      const tokens = editTokens.filter(tok => archivedText.includes(tok))
      check('archive SQL, source and edit prefix are identical before restore',
        dbText === archivedText && tokens[0] === firstToken &&
        tokens.every((tok, i) => tok === editTokens[i] && dbText.split(tok).length === 2),
        { dbLength: dbText.length, fileLength: archivedText.length, captured: tokens.length })
    } finally { saved.destroy(); zip.close() }

    // Retention: keep only the latest 2 archives and leave unrelated files.
    await sleep(1100)
    const previousRun = await runBackup('retention2')
    await sleep(1100)
    const retentionRun = await runBackup('retention3')
    const backupNames = [...dav.files.keys()].map(k => k.split('/').pop()!).filter(n => /^coltex-backup-/.test(n)).sort()
    const notesKept = dav.files.has('/backups/notes.txt')
    report.sections.retention = { latest: retentionRun.file, names: backupNames, notesKept, keep: 2 }
    check('backup retention keeps configured count and unrelated files', previousRun.status === 'success' && retentionRun.status === 'success' && backupNames.length === 2 && notesKept && backupNames.includes(previousRun.file) && backupNames.includes(retentionRun.file), report.sections.retention)

    // Destination failures: unavailable, 507, interrupted upload, then recovery.
    dav.setMode('unavailable')
    const unavailableRun = await runBackup('unavailable')
    dav.setMode('out-of-space')
    const fullRun = await runBackup('full')
    dav.setMode('normal')
    dav.abortNextUpload()
    const abortedRun = await runBackup('aborted')
    const partialFilesBefore = [...dav.files.keys()].filter(k => /^coltex-backup-/.test(k.split('/').pop()!)).map(k => k.split('/').pop()!)
    dav.setMode('normal')
    await sleep(1100)
    const recoveryRun = await runBackup('recovery')
    await api(sourceEnv, sourceAdmin.jar, 'POST', '/admin/backup/test', { json: {} })
    report.sections.backupFailures = {
      unavailable: { status: unavailableRun.status, error: unavailableRun.error, elapsedMs: unavailableRun.elapsedMs },
      outOfSpace: { status: fullRun.status, error: fullRun.error },
      abortedUpload: { status: abortedRun.status, error: abortedRun.error, partialFilesBefore },
      recovery: { status: recoveryRun.status, file: recoveryRun.file },
    }
    check('backup destination failures are reported and later backup succeeds', unavailableRun.status === 'failed' && fullRun.status === 'failed' && abortedRun.status === 'failed' && recoveryRun.status === 'success', report.sections.backupFailures)

    // ------------------------------------------------ plain restore into fresh
    const restorePlain = async () => {
      await resetTarget(targetEnv)
      const name = path.basename(plainHostPath)
      await fs.copyFile(plainHostPath, path.join(targetEnv.dataDir, 'data', name))
      await fs.chmod(path.join(targetEnv.dataDir, 'data', name), 0o644)
      const cli = await restoreCli(targetEnv, name)
      const startMs = cli.code === 0 ? await startTarget(targetEnv) : null
      return { cli, startMs, name }
    }
    const plainRestore = await restorePlain()
    report.sections.plainRestore = plainRestore
    check('plain backup restores into fresh instance with product CLI', plainRestore.cli.code === 0 && plainRestore.startMs !== null, { code: plainRestore.cli.code, stdoutTail: plainRestore.cli.stdout.slice(-500), stderrTail: plainRestore.cli.stderr.slice(-500), restoreMs: plainRestore.cli.elapsedMs, startMs: plainRestore.startMs })

    if (plainRestore.cli.code === 0) {
      // Verify users, permissions, ownership, project settings, files, binary, empty folders.
      const targetOwner = await signIn(targetEnv, owner.email, owner.password)
      const targetEditor = await signIn(targetEnv, editor.email, editor.password)
      const targetReviewer = await signIn(targetEnv, reviewer.email, reviewer.password)
      const targetViewer = await signIn(targetEnv, viewer.email, viewer.password)
      const targetOutsider = await signIn(targetEnv, outsider.email, outsider.password)
      const roles: Record<string, any> = {}
      for (const [name, user] of [['owner', targetOwner], ['editor', targetEditor], ['reviewer', targetReviewer], ['viewer', targetViewer]] as const) {
        const res = await api(targetEnv, user.jar, 'GET', `/projects/${projectId}`)
        roles[name] = { status: res.status, role: res.ok ? (await res.json() as any).role : null }
      }
      const outsiderRes = await api(targetEnv, targetOutsider.jar, 'GET', `/projects/${projectId}`)
      roles.outsider = { status: outsiderRes.status }
      const restoredTree = await json<any>(targetEnv, targetOwner.jar, 'GET', `/projects/${projectId}`)
      const restoredMain = await readSource(targetEnv, targetOwner.jar, projectId, 'main.tex')
      const restoredCh1 = await readSource(targetEnv, targetOwner.jar, projectId, 'chapters/ch1.tex')
      const restoredBlob = (await getFile(targetEnv, targetOwner.jar, projectId, 'fig.bin')).arrayBuffer()
      const blobEqual = Buffer.from(await restoredBlob).equals(Buffer.from([0, 1, 2, 3, 254, 255, 0, 10, 13, 128]))
      const emptyFolderPreserved = (restoredTree.folders ?? []).includes('empty-dir')
      const sourceTree = await json<any>(sourceEnv, owner.jar, 'GET', `/projects/${projectId}`)
      const bridgeFileRestored = restoredTree.files?.some((f: any) => f.path === 'from-bridge.txt')
      // Review, chat, history/labels, settings.
      const restoredReview = await json<any>(targetEnv, targetOwner.jar, 'GET', `/projects/${projectId}/review`)
      const restoredThread = restoredReview.threads.find((t: any) => t.id === thread.id)
      const restoredChat = await json<any>(targetEnv, targetOwner.jar, 'GET', `/projects/${projectId}/chat`)
      const restoredHistory = await historyVersions(targetEnv, targetOwner.jar, projectId)
      const restoredOldVersion = await json<any>(targetEnv, targetOwner.jar, 'GET', `/projects/${projectId}/history/${v1.versionId}/file?path=main.tex`)
      const restoredLabels = restoredHistory.versions.flatMap((v: any) => v.labels ?? []).map((l: any) => l.name)
      const restoredSettings = restoredTree.project
      const targetAdmin = await signIn(targetEnv, sourceAdmin.email, sourceAdmin.password)
      const restoredConfig = await json<any>(targetEnv, targetAdmin.jar, 'GET', '/admin/backup')
      // Compile, edit, download and new snapshot after restore.
      const comp = await compile(targetEnv, targetOwner.jar, projectId, {})
      let logOk = false
      if (comp.ok && comp.body?.buildId) {
        const log = await api(targetEnv, targetOwner.jar, 'GET', `/projects/${projectId}/builds/${comp.body.buildId}/output.log`)
        logOk = log.ok
      }
      const newFileRes = await api(targetEnv, targetOwner.jar, 'PUT', `/projects/${projectId}/files/post-restore.tex`, { body: 'Post restore edit\n', headers: { 'content-type': 'text/plain' } })
      const postCommit = await json<any>(targetEnv, targetOwner.jar, 'POST', `/projects/${projectId}/history/commit`, { message: 'Post restore snapshot' })
      // Download zip after restore.
      const zipRes = await api(targetEnv, targetOwner.jar, 'GET', `/projects/${projectId}/download.zip`)
      const zipBytes = zipRes.ok ? Buffer.from(await zipRes.arrayBuffer()) : Buffer.alloc(0)
      // Git bridge existing clone: point remote at restored instance and fetch/push.
      let bridgeFetchOk = false
      let bridgePushOk = false
      let bridgeError = ''
      if (gitCloneOk) {
        const targetGitUrl = `http://git:${gitToken.token}@127.0.0.1:${targetEnv.httpPort}/api/git/${projectId}.git`
        try {
          await execFileAsync('git', ['-C', gitDir, 'remote', 'set-url', 'origin', targetGitUrl])
          await execFileAsync('git', ['-C', gitDir, 'fetch', '--quiet', 'origin'], { timeout: 60_000 })
          bridgeFetchOk = true
          // The restored project may have advanced since the clone; reconcile like a normal developer.
          try {
            await execFileAsync('git', ['-C', gitDir, 'pull', '--rebase', '--quiet', 'origin', 'main'], { timeout: 60_000 })
          } catch {
            // If local branch already up to date, pull may report no-op; continue.
          }
          await fs.writeFile(path.join(gitDir, 'after-restore.txt'), 'Pushed after restore.\n')
          await execFileAsync('git', ['-C', gitDir, 'add', 'after-restore.txt'])
          await execFileAsync('git', ['-C', gitDir, '-c', 'user.name=Validation', '-c', 'user.email=validation@test', 'commit', '-m', 'after restore'], { timeout: 60_000 })
          await execFileAsync('git', ['-C', gitDir, 'push', '--quiet', 'origin', 'HEAD:main'], { timeout: 60_000 })
          bridgePushOk = true
        } catch (err) {
          bridgeError = String((err as any).stderr ?? (err as Error).message).slice(0, 600)
        }
      }
      const afterBridgePushTree = await json<any>(targetEnv, targetOwner.jar, 'GET', `/projects/${projectId}`)
      // Restored project must contain at least one edit token captured during backup; edits after backup may be absent (RPO).
      const tokensInRestored = editTokens.filter(t => restoredMain.includes(t))
      const sourceMainAtEnd = await readSource(sourceEnv, owner.jar, projectId, 'main.tex')
      const postBackupTokensInRestored = editTokens.filter(t => !sourceMainAtEnd.includes(t) && restoredMain.includes(t)).length
      // Plain restore session/secret behavior: source admin cookie must not authenticate on target (new secret).
      const oldAdminCookieRes = await api(targetEnv, sourceAdmin.jar, 'GET', '/projects')
      const sourceSecret = await fs.readFile(path.join(sourceEnv.dataDir, 'data', '.secret'), 'utf8').catch(() => '')
      const targetSecret = await fs.readFile(path.join(targetEnv.dataDir, 'data', '.secret'), 'utf8').catch(() => '')
      const restoredAdmin = targetAdmin
      report.sections.plainRestoreVerification = {
        roles, settings: { engine: restoredSettings.engine, autoRoot: restoredSettings.autoRoot, rootFile: restoredSettings.rootFile, name: restoredSettings.name },
        files: { mainCapturedDuringEditing: editTokens.length > 0 && restoredMain.includes('DURING_BACKUP_'), mainMatchesCurrentSource: restoredMain === sourceMainAtEnd, ch1Ok: restoredCh1 === 'Chapter one synthetic content.\n', blobEqual, emptyFolderPreserved, bridgeFileRestored, treeFilesMatch: JSON.stringify(restoredTree.files?.map((f: any) => f.path).sort()) === JSON.stringify(sourceTree.files?.map((f: any) => f.path).sort()) },
        backupDuringEditing: { editsDuringBackup: editCount, tokensInRestored: tokensInRestored.length, postBackupTokensAbsentAsExpected: editTokens.length - tokensInRestored.length, firstRestoredToken: tokensInRestored[0] ?? null },
        review: { threadRestored: !!restoredThread, messages: restoredThread?.messages?.map((m: any) => m.content), changes: restoredReview.changes?.length },
        chat: restoredChat.messages?.map((m: any) => m.content),
        history: { versions: restoredHistory.versions.length, oldVersionFileOk: restoredOldVersion.text?.includes('Version one content.'), labels: restoredLabels, finalMessage: restoredHistory.versions[0]?.message },
        systemConfig: { backupConfigUrl: restoredConfig.config?.url, schedule: restoredConfig.config?.schedule, keep: restoredConfig.config?.keep, hasPassword: restoredConfig.config?.hasPassword, runsRestored: restoredConfig.runs?.length },
        postRestoreOperations: { compileStatus: comp.body?.status, logOk, newFileStatus: newFileRes.status, postCommitCreated: postCommit.created, downloadZipBytes: zipBytes.length, downloadZipSignature: zipBytes.subarray(0, 2).toString() },
        gitBridge: { fetchOk: bridgeFetchOk, pushOk: bridgePushOk, error: bridgeError, pushedFileVisible: afterBridgePushTree.files?.some((f: any) => f.path === 'after-restore.txt') },
        secret: { sourceCookieOnTargetStatus: oldAdminCookieRes.status, secretChanged: !!sourceSecret && !!targetSecret && sourceSecret !== targetSecret, passwordLoginWorks: !!restoredAdmin.cookie() },
      }
      const v = report.sections.plainRestoreVerification
      v.files.byteExact = restoredMain === archivedText && blobEqual && v.files.ch1Ok
      const allOk = v.roles.owner.role === 'owner' && v.roles.editor.role === 'editor' && v.roles.reviewer.role === 'reviewer' && v.roles.viewer.role === 'viewer' && v.roles.outsider.status === 404 &&
        v.settings.engine === 'xelatex' && v.settings.autoRoot === false && v.settings.rootFile === 'main.tex' &&
        v.files.mainCapturedDuringEditing && v.files.ch1Ok && v.files.blobEqual && v.files.emptyFolderPreserved && v.files.bridgeFileRestored && v.files.treeFilesMatch &&
        restoredMain === archivedText && v.backupDuringEditing.tokensInRestored >= 1 && v.review.threadRestored && v.review.messages?.length === 2 && v.review.changes >= 1 &&
        v.chat.includes('Chat before backup') && v.chat.includes('Editor chat reply') &&
        v.history.oldVersionFileOk && v.history.labels.includes('release-v2') &&
        v.systemConfig.backupConfigUrl === backupUrl && v.systemConfig.schedule === 'daily' && v.systemConfig.keep === 2 &&
        v.postRestoreOperations.compileStatus === 'success' && v.postRestoreOperations.newFileStatus === 204 && v.postRestoreOperations.postCommitCreated &&
        v.postRestoreOperations.downloadZipSignature === 'PK' && v.gitBridge.fetchOk && v.gitBridge.pushOk && v.gitBridge.pushedFileVisible &&
        v.secret.sourceCookieOnTargetStatus === 401 && v.secret.secretChanged && v.secret.passwordLoginWorks
      check('plain restore preserves accounts, roles, files, binary, empty folders, review, chat, history, settings, bridge and post-restore operations', allOk, v)
    }

    // Wrong backup password, corrupted archive, non-empty protection.
    // First produce an encrypted backup on the source.
    await sleep(1100)
    await json(sourceEnv, sourceAdmin.jar, 'PUT', '/admin/backup', { encryptionPassword: 'Validation-Backup-Password-1' })
    // Include a many-file project only in the encrypted drill. The source
    // manifest is independent of the backup and the restored database.
    const manifest = new Map<string, string>()
    const digest = (data: Buffer | string) => createHash('sha256').update(data).digest('hex')
    let largeId = '', originalBytes = 0
    let reviewRecord: { id: string; docId: string; userId: string; text: string } | undefined
    if (flags.large === 'true') {
      const entries = [
        { name: 'main.tex', data: '\\documentclass{article}\n\\begin{document}\n\\typeout{LARGERESTORED}\n\\input{parts/f0.tex}\n\\end{document}\n' },
        ...Array.from({ length: 1000 }, (_, i) => ({ name: 'parts/f' + i + '.tex', data: 'Section ' + i + '.\n' })),
      ]
      for (const { name, data } of entries) {
        manifest.set(name, digest(data))
        originalBytes += Buffer.byteLength(data)
      }
      const imported = await api(sourceEnv, owner.jar, 'POST', '/projects/import?name=Large-' + runId, {
        body: await makeZip(entries), headers: { 'content-type': 'application/zip' },
      })
      if (!imported.ok) throw new Error('Large project import failed: ' + imported.status)
      largeId = (await imported.json() as any).project.id
      for (let i = 0; i < 32; i++) {
        const name = 'asset-' + i + '.bin'
        const data = randomBytes(4 * 1024 * 1024)
        await putFile(sourceEnv, owner.jar, largeId, name, data)
        originalBytes += data.length
        manifest.set(name, digest(data))
      }
      await addMember(sourceEnv, owner, largeId, reviewer, 'reviewer')
      await addMember(sourceEnv, owner, largeId, editor, 'editor')
      await addMember(sourceEnv, owner, largeId, viewer, 'viewer')
      const file = await resolveDoc(sourceEnv, owner.jar, largeId, 'parts/f999.tex')
      const live = await connectCollab(sourceEnv, reviewer.cookie(), largeId, file)
      try {
        const token = 'Review 中🙂 '
        applyTrackedEdits(live.doc, [{ fromA: 0, toA: 0, insert: token }], reviewer.id, Date.now())
        await waitFor(() => !live.provider.unsyncedChanges, 'large project proposal ack')
        const state = await json<any>(sourceEnv, owner.jar, 'GET', '/projects/' + largeId + '/review')
        if (state.changes.length !== 1 || state.changes[0].text !== token || state.changes[0].userId !== reviewer.id) {
          throw new Error('Missing source proposal')
        }
        reviewRecord = state.changes[0]
        manifest.set('parts/f999.tex', digest(token + 'Section 999.\n'))
        originalBytes += Buffer.byteLength(token)
      } finally { await live.close() }
      await json(sourceEnv, owner.jar, 'POST', '/projects/' + largeId + '/history/commit', { message: 'Large assets' })
    }
    const duringBackup = async () => {
      if (!largeId) return runBackup('encrypted')
      const id = await createProject(sourceEnv, owner.jar, 'Concurrent saves ' + runId, { 'main.tex': 'Initial\n' })
      const doc = await resolveDoc(sourceEnv, owner.jar, id, 'main.tex')
      const writer = await connectCollab(sourceEnv, owner.cookie(), id, doc)
      const pg = await openPg(sourceEnv)
      const durations: number[] = []
      let done = false
      let during = 0
      let error: unknown
      const running = runBackup('encrypted').catch(err => {
        error = err
        return null
      }).finally(() => { done = true })
      try {
        await sleep(200)
        while (!done && durations.length < 90) {
          const start = performance.now()
          const n = durations.length + 1
          writer.text.insert(0, '% save ' + n + '\n')
          const receipt = await watchReceipt(writer.provider, n, start)
          const [disk, stored] = await Promise.all([
            readDiskFile(sourceEnv, id, 'main.tex'), storedDocText(pg, doc),
          ])
          if (disk.toString() !== writer.text.toString() || stored !== writer.text.toString()) throw new Error('Concurrent backup save mismatch')
          if (!done) during++
          durations.push(round(receipt.savedMs))
        }
        const run = await running
        if (!run) throw error
        report.sections.concurrentBackup = { during, durations, maxMs: Math.max(0, ...durations) }
        check('saved while the large archive was still running, with matching disk and database',
          during > 0 && durations.every(n => n <= 15_000), report.sections.concurrentBackup)
        return run
      } finally {
        await Promise.allSettled([running, pg.end(), writer.close()])
      }
    }
    const encryptedRun = await duringBackup()
    const encryptedFile = encryptedRun.file
    const encryptedBytes = encryptedFile ? dav.files.get(`/backups/${encryptedFile}`) : undefined
    report.sections.encryptedBackup = { ...encryptedRun, fileBytes: encryptedBytes?.length ?? 0 }
    check('encrypted backup is produced with .zip.enc', encryptedRun.status === 'success' && /\.zip\.enc$/.test(encryptedFile ?? '') && !!encryptedBytes, report.sections.encryptedBackup)
    if (encryptedBytes && encryptedFile) {
      const encHost = path.join(scratch, 'encrypted.zip.enc')
      await fs.writeFile(encHost, encryptedBytes, { mode: 0o600 })
      // Wrong password on a fresh target.
      await resetTarget(targetEnv)
      await fs.copyFile(encHost, path.join(targetEnv.dataDir, 'data', encryptedFile))
      await fs.chmod(path.join(targetEnv.dataDir, 'data', encryptedFile), 0o644)
      const wrong = await restoreCli(targetEnv, encryptedFile, {}, 'Wrong-Backup-Password-1')
      await compose(targetEnv, ['start', 'server'], { timeout: 60_000 })
      await waitHealthy(targetEnv, 60_000)
      const setupAfterWrongStart = await (await fetch(targetEnv.base + '/api/setup')).json() as any
      await docker(['stop', '-t', '20', containerName(targetEnv, 'server')], { allowFailure: true })
      check('restore rejects wrong encryption password without changing target', wrong.code !== 0 && /Wrong password/i.test(wrong.stderr + wrong.stdout) && setupAfterWrongStart.needsSetup === true, { code: wrong.code, output: (wrong.stderr + wrong.stdout).slice(-500), setupAfterWrongStart })
      // Correct password on a fresh target.
      await resetTarget(targetEnv)
      await fs.copyFile(encHost, path.join(targetEnv.dataDir, 'data', encryptedFile))
      await fs.chmod(path.join(targetEnv.dataDir, 'data', encryptedFile), 0o644)
      const correct = await restoreCli(targetEnv, encryptedFile, {}, 'Validation-Backup-Password-1')
      const startMs = correct.code === 0 ? await startTarget(targetEnv) : null
      let encryptedVerify: any = null
      if (correct.code === 0) {
        const oldAdminCookie = await api(targetEnv, sourceAdmin.jar, 'GET', '/projects')
        const targetOwner = await signIn(targetEnv, owner.email, owner.password)
        const main = await readSource(targetEnv, targetOwner.jar, projectId, 'main.tex')
        const config = await json<any>(targetEnv, sourceAdmin.jar, 'GET', '/admin/backup')
        const connectionTest = await api(targetEnv, sourceAdmin.jar, 'POST', '/admin/backup/test', { json: {} })
        const sourceSecret = await fs.readFile(path.join(sourceEnv.dataDir, 'data', '.secret'), 'utf8').catch(() => '')
        const targetSecret = await fs.readFile(path.join(targetEnv.dataDir, 'data', '.secret'), 'utf8').catch(() => '')
        if (largeId) {
          const tree = await json<any>(targetEnv, targetOwner.jar, 'GET', '/projects/' + largeId)
          const names = new Set(tree.files.map((f: any) => f.path))
          let matching = 0
          for (const [name, hash] of manifest) {
            const bytes = await fs.readFile(path.join(targetEnv.dataDir, 'data', 'projects', largeId, name))
            if (names.has(name) && digest(bytes) === hash) matching++
          }
          const reviewUser = await signIn(targetEnv, reviewer.email, reviewer.password)
          const { role } = await json<any>(targetEnv, reviewUser.jar, 'GET', '/projects/' + largeId)
          const denied = await api(targetEnv, reviewUser.jar, 'PUT', '/projects/' + largeId + '/files/main.tex', {
            body: 'forbidden', headers: { 'content-type': 'text/plain' },
          })
          const members = await json<any[]>(targetEnv, targetOwner.jar, 'GET', '/projects/' + largeId + '/members')
          const roles = new Map(members.map(m => [m.userId, m.role]))
          const restored = await json<any>(targetEnv, targetOwner.jar, 'GET', '/projects/' + largeId + '/review')
          const change = restored.changes[0]
          const identities = !!reviewRecord && restored.changes.length === 1 && change.id === reviewRecord.id &&
            change.userId === reviewer.id && change.docId === reviewRecord.docId && change.text === reviewRecord.text
          const ok = tree.role === 'owner' && roles.get(editor.id) === 'editor' && roles.get(reviewer.id) === 'reviewer' &&
            roles.get(viewer.id) === 'viewer' && !roles.has(outsider.id)
          check('large encrypted restore preserves membership and exact pending authorship', identities && ok,
            { identities, roles: ok, pending: restored.changes.length })
          const compiled = await compile(targetEnv, targetOwner.jar, largeId, {})
          const verified = await verifyCompile(targetEnv, targetOwner.jar, largeId, compiled, 'LARGERESTORED')
          report.sections.large = { originalBytes, files: manifest.size, matching, restoredFiles: names.size,
            archiveBytes: encryptedBytes.length, backupMs: encryptedRun.elapsedMs, restoreMs: correct.elapsedMs,
            startMs, role, reviewerWrite: denied.status, verified }
          check('large encrypted restore matches every hash, denies direct reviewer writes and compiles',
            matching === manifest.size && names.size === manifest.size && role === 'reviewer' && denied.status === 403 && verified, report.sections.large)
        }
        encryptedVerify = {
          oldAdminCookieStatus: oldAdminCookie.status, mainRestored: main === await readSource(sourceEnv, owner.jar, projectId, 'main.tex'), backupConfigEncrypted: config.config.encrypted,
          backupConfigPasswordUsableOnTarget: connectionTest.ok, secretPreserved: sourceSecret === targetSecret,
          newLoginWorks: !!targetOwner.cookie(), restoreMs: correct.elapsedMs, startMs,
        }
      }
      report.sections.encryptedRestore = { cliCode: correct.code, stdoutTail: correct.stdout.slice(-500), stderrTail: correct.stderr.slice(-500), verify: encryptedVerify }
      check('encrypted restore succeeds and preserves session secret/encrypted settings', correct.code === 0 && encryptedVerify?.oldAdminCookieStatus === 200 && encryptedVerify?.secretPreserved && encryptedVerify?.backupConfigPasswordUsableOnTarget && encryptedVerify?.mainRestored, report.sections.encryptedRestore)
    }

    // Corrupted plain archive must fail safely on a fresh target.
    await resetTarget(targetEnv)
    const corruptName = path.basename(plainHostPath)
    const corruptBytes = plainBytes.subarray(0, Math.floor(plainBytes.length / 2))
    await fs.writeFile(path.join(targetEnv.dataDir, 'data', corruptName), corruptBytes)
    const corruptRestore = await restoreCli(targetEnv, corruptName)
    await compose(targetEnv, ['start', 'server'], { timeout: 60_000 })
    await waitHealthy(targetEnv, 60_000)
    const setupAfterCorrupt = await (await fetch(targetEnv.base + '/api/setup')).json() as any
    report.sections.corruptedBackup = { code: corruptRestore.code, output: (corruptRestore.stderr + corruptRestore.stdout).slice(-500), setupAfter: setupAfterCorrupt }
    check('corrupted backup is rejected without corrupting the fresh target', corruptRestore.code !== 0 && setupAfterCorrupt.needsSetup === true, report.sections.corruptedBackup)

    // Non-empty target restore protection (target currently fresh; restore once then try again).
    await docker(['stop', '-t', '20', containerName(targetEnv, 'server')], { allowFailure: true })
    await fs.copyFile(plainHostPath, path.join(targetEnv.dataDir, 'data', corruptName))
    const staleBridge = path.join(targetEnv.dataDir, 'data/git-bridge', projectId + '.git')
    await fs.mkdir(staleBridge, { recursive: true })
    const refused = await restoreCli(targetEnv, corruptName)
    const marked = (await fs.readdir(path.join(targetEnv.dataDir, 'data'))).includes('.restore-in-progress')
    check('restore preflights an existing Git bridge before database import',
      refused.code !== 0 && (refused.stderr + refused.stdout).includes(projectId + '.git already exists') && !marked)
    await fs.rmdir(staleBridge)
    const firstRestore = await restoreCli(targetEnv, corruptName)
    const secondRestore = await restoreCli(targetEnv, corruptName)
    report.sections.nonEmptyProtection = { firstCode: firstRestore.code, secondCode: secondRestore.code, secondOutput: (secondRestore.stderr + secondRestore.stdout).slice(-500) }
    check('restore refuses to overwrite a non-empty instance', firstRestore.code === 0 && secondRestore.code !== 0 && /already has data|already has files|already exists/i.test(secondRestore.stderr + secondRestore.stdout), report.sections.nonEmptyProtection)

    // S3-compatible target restore and short storage outage/recovery.
    const s3Env = {
      STORAGE: 's3', S3_ENDPOINT: s3.containerUrl, S3_BUCKET: 'coltex', S3_ACCESS_KEY_ID: 'test', S3_SECRET_ACCESS_KEY: 'test', S3_PATH_STYLE: 'true',
    }
    await resetTarget(targetEnv, s3Env)
    await fs.copyFile(plainHostPath, path.join(targetEnv.dataDir, 'data', corruptName))
    await fs.chmod(path.join(targetEnv.dataDir, 'data', corruptName), 0o644)
    const s3Restore = await restoreCli(targetEnv, corruptName, s3Env)
    const s3StartMs = s3Restore.code === 0 ? await startTarget(targetEnv, s3Env) : null
    let s3Verify: any = null
    if (s3Restore.code === 0) {
      const s3Owner = await signIn(targetEnv, owner.email, owner.password)
      const s3Main = await readSource(targetEnv, s3Owner.jar, projectId, 'main.tex')
      const s3Blob = Buffer.from(await (await getFile(targetEnv, s3Owner.jar, projectId, 'fig.bin')).arrayBuffer())
      const objectsAfterRestore = s3.objects.size
      // Short S3 outage: new write must fail; files may still come from mirror; then recover.
      s3.setUnavailable(true)
      const failedWrite = await api(targetEnv, s3Owner.jar, 'PUT', `/projects/${projectId}/files/outage.tex`, { body: 'during outage\n', headers: { 'content-type': 'text/plain' } })
      s3.setUnavailable(false)
      await sleep(300)
      const recoveredWrite = await api(targetEnv, s3Owner.jar, 'PUT', `/projects/${projectId}/files/recovered.tex`, { body: 'after outage\n', headers: { 'content-type': 'text/plain' } })
      const recoveredRead = await readSource(targetEnv, s3Owner.jar, projectId, 'recovered.tex').catch(() => '')
      const s3Compile = await compile(targetEnv, s3Owner.jar, projectId, {})
      s3Verify = {
        mainRestored: s3Main === archivedText, blobEqual: s3Blob.equals(Buffer.from([0, 1, 2, 3, 254, 255, 0, 10, 13, 128])),
        objectsAfterRestore, failedWriteStatus: failedWrite.status, recoveredWriteStatus: recoveredWrite.status, recoveredReadOk: recoveredRead === 'after outage\n',
        compileStatus: s3Compile.body?.status, restoreMs: s3Restore.elapsedMs, startMs: s3StartMs,
      }
    }
    report.sections.s3Restore = { cliCode: s3Restore.code, stdoutTail: s3Restore.stdout.slice(-500), stderrTail: s3Restore.stderr.slice(-500), verify: s3Verify }
    check('backup restores into S3-compatible storage and recovers after short S3 outage', s3Restore.code === 0 && s3Verify?.mainRestored && s3Verify?.blobEqual && s3Verify?.objectsAfterRestore > 0 && s3Verify?.failedWriteStatus >= 400 && s3Verify?.recoveredWriteStatus === 204 && s3Verify?.recoveredReadOk && s3Verify?.compileStatus === 'success', report.sections.s3Restore)

    // RPO/RTO summary from the actual plain restore drill.
    report.sections.rpoRto = {
      plainBackupElapsedMs: plainRun.elapsedMs, plainBackupBytes: plainBytes.length,
      plainRestoreCliMs: plainRestore.cli.elapsedMs, plainTargetStartMs: plainRestore.startMs,
      backupPoint: plainRun.startedAt, restoredByteExact: report.sections.plainRestoreVerification?.files.byteExact === true,
      rpo: 'Manual backup restores all flushed project files, Yjs/review state, database rows and snapshots as of the backup run; edits made after the backup flush are not included. Scheduled backups can leave up to the schedule interval plus current run duration since the last backup.',
      rto: 'Restore CLI time + target server start in this drill (see measured values); excludes network transfer. See the optional large encrypted drill for a separate measurement.',
    }
  } catch (err) {
    report.errors.push(String((err as Error).stack ?? err))
    console.error('UNEXPECTED ERROR', err)
  } finally {
    await compose(targetEnv, ['down', '-v', '--remove-orphans'], { allowFailure: true, timeout: 90_000 }).catch(() => {})
    await fs.rm(targetEnv.dataDir, { recursive: true, force: true }).catch(() => {})
    await fs.rm(scratch, { recursive: true, force: true }).catch(() => {})
    await dav.close().catch(() => {})
    await s3.close().catch(() => {})
    report.finishedAt = new Date().toISOString()
    report.ok = report.errors.length === 0 && (flags.large !== 'true' || !!report.sections.large) && report.checks.every((c: any) => c.ok)
    await fs.writeFile(outFile, JSON.stringify(report, null, 2))
    console.log(JSON.stringify({ ok: report.ok, outFile, checks: report.checks.length, failed: report.checks.filter((c: any) => !c.ok).map((c: any) => c.name), errors: report.errors.length }))
    setTimeout(() => process.exit(report.ok ? 0 : 1), 50).unref()
    process.exit(report.ok ? 0 : 1)
  }
}

await main()
