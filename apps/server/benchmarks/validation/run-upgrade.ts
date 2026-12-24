import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import * as Y from 'yjs'
import { applyTrackedEdits, relPos, TEXT_KEY } from '@coltex/review'
import {
  addMember, api, compile, compose, connectCollab, containerName, createCommentFromDoc, createProject, docker,
  getFile, historyVersions, inviteUser, json, newJar, openPg, parseFlags, putFile, readSource, resolveDoc,
  setupAdmin, signIn, sleep, stats, valEnv, waitFor, waitHealthy, type CookieJar, type User,
} from './lib.ts'
import { startValidationWebDav } from './fake-webdav.ts'

const { flags } = parseFlags()
const oldServerImage = flags['old-server-image'] ?? 'coltex-v006:server'
const oldCompilerImage = flags['old-compiler-image'] ?? 'coltex-v006:compiler'
const currentServerImage = process.env.VAL_SERVER_IMAGE ?? 'coltex-validation:server'
const currentCompilerImage = process.env.VAL_COMPILER_IMAGE ?? 'coltex-validation:compiler'
const oldEnv = valEnv({ project: 'coltex-upgrade', dataDir: '/tmp/coltex-upgrade-old', httpPort: 3801, pgPort: 5447, valkeyPort: 6397 })
const targetEnv = valEnv({ project: 'coltex-upgrade-restore', dataDir: '/tmp/coltex-upgrade-restore', httpPort: 3812, pgPort: 5448, valkeyPort: 6398 })
const oldComposeEnv = { VAL_SERVER_IMAGE: oldServerImage, VAL_COMPILER_IMAGE: oldCompilerImage }
const currentComposeEnv = { VAL_SERVER_IMAGE: currentServerImage, VAL_COMPILER_IMAGE: currentCompilerImage }
const outFile = flags.out ?? '/tmp/coltex-validation-upgrade.json'
const report: any = {
  oldServerImage, oldCompilerImage, currentServerImage, currentCompilerImage,
  old: { base: oldEnv.base, project: oldEnv.project }, target: { base: targetEnv.base, project: targetEnv.project },
  startedAt: new Date().toISOString(), checks: [], sections: {}, errors: [],
}
const check = (name: string, ok: boolean, detail: any = {}) => {
  report.checks.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${JSON.stringify(detail).slice(0, 1200)}`)
}
async function resetStack(env: ReturnType<typeof valEnv>, composeEnv: Record<string, string>) {
  await compose(env, ['down', '-v', '--remove-orphans'], { allowFailure: true, env: composeEnv, timeout: 90_000 })
  await fs.rm(env.dataDir, { recursive: true, force: true })
  const dirs = [env.dataDir, path.join(env.dataDir, 'data'), path.join(env.dataDir, 'data', 'projects'), path.join(env.dataDir, 'data', 'outputs')]
  for (const p of dirs) await fs.mkdir(p, { recursive: true })
  for (const p of dirs) await fs.chmod(p, 0o777)
  await compose(env, ['up', '-d', '--no-build'], { env: composeEnv, timeout: 180_000 })
  await waitHealthy(env, 90_000)
}
async function restoreCli(env: ReturnType<typeof valEnv>, composeEnv: Record<string, string>, fileName: string, password: string) {
  const started = performance.now()
  const res = await compose(env, ['run', '--rm', '--no-deps', '-T', '-e', `COLTEX_BACKUP_PASSWORD=${password}`, 'server', 'node', 'src/cli.ts', 'restore', `/data/${fileName}`], { allowFailure: true, env: composeEnv, timeout: 180_000 })
  return { code: res.code, stdout: res.stdout, stderr: res.stderr, elapsedMs: Math.round(performance.now() - started) }
}
async function waitOldStop(env: ReturnType<typeof valEnv>) {
  const t = performance.now()
  const r = await docker(['stop', '-t', '20', containerName(env, 'server')], { allowFailure: true, timeout: 40_000 })
  return { code: r.code, elapsedMs: Math.round(performance.now() - t) }
}
function article(marker: string): string {
  return `\\documentclass{article}\n\\begin{document}\n\\title{Upgrade Paper}\\author{Validation}\\maketitle\n\\typeout{${marker}}\n\\section{Intro}\nUpgrade drill content with $x^2+y^2=z^2$.\n\\end{document}\n`
}

async function main() {
  const dav = await startValidationWebDav({ username: 'upgrade', password: 'upgrade-webdav-password' })
  let backupHostPath = ''
  try {
    // ------------------------------------------------------ old version seed
    await resetStack(oldEnv, oldComposeEnv)
    const admin = await setupAdmin(oldEnv)
    const runId = Date.now()
    const owner = await inviteUser(oldEnv, admin, `up-owner+${runId}@validation.test`, 'Correct-horse-2', { name: 'Upgrade Owner' })
    const editor = await inviteUser(oldEnv, admin, `up-editor+${runId}@validation.test`, 'Correct-horse-3', { name: 'Upgrade Editor' })
    const viewer = await inviteUser(oldEnv, admin, `up-viewer+${runId}@validation.test`, 'Correct-horse-4', { name: 'Upgrade Viewer' })
    const reviewer = await inviteUser(oldEnv, admin, `up-reviewer+${runId}@validation.test`, 'Correct-horse-5', { name: 'Upgrade Reviewer' })
    const binary = Buffer.from([0, 1, 2, 3, 250, 255, 0, 10, 13, 65, 66])
    const projectId = await createProject(oldEnv, owner.jar, 'UpgradeLegacy ' + runId, {
      'main.tex': article('OLD_VERSION_CONTENT'),
      'chapters/ch1.tex': 'Legacy chapter one.\n',
      'fig.bin': binary,
    })
    await json(oldEnv, owner.jar, 'PATCH', `/projects/${projectId}`, { engine: 'xelatex', spellCheckLanguage: 'en_US' })
    await addMember(oldEnv, owner, projectId, editor, 'editor')
    await addMember(oldEnv, owner, projectId, reviewer, 'reviewer')
    await addMember(oldEnv, owner, projectId, viewer, 'viewer')
    await putFile(oldEnv, owner.jar, projectId, 'main.tex', article('OLD_VERSION_V2'))
    const v2 = await json<any>(oldEnv, owner.jar, 'POST', `/projects/${projectId}/history/commit`, { message: 'Legacy v2' })
    await putFile(oldEnv, owner.jar, projectId, 'main.tex', article('OLD_VERSION_V3'))
    const v3 = await json<any>(oldEnv, owner.jar, 'POST', `/projects/${projectId}/history/commit`, { message: 'Legacy v3' })
    const label = await json<any>(oldEnv, owner.jar, 'POST', `/projects/${projectId}/history/labels`, { name: 'legacy-label', versionId: v3.versionId })
    const docId = await resolveDoc(oldEnv, owner.jar, projectId, 'main.tex')
    const ownerDoc = await connectCollab(oldEnv, owner.cookie(), projectId, docId)
    await waitFor(() => (ownerDoc.provider as any).unsyncedChanges === 0, 'old owner doc', { timeoutMs: 10_000, intervalMs: 5 })
    const thread = await createCommentFromDoc(oldEnv, owner.jar, projectId, docId, 'Legacy comment', 0, 8, ownerDoc.doc)
    await json(oldEnv, viewer.jar, 'POST', `/projects/${projectId}/review/threads/${thread.id}/messages`, { content: 'Legacy viewer reply' })
    const reviewerDoc = await connectCollab(oldEnv, reviewer.cookie(), projectId, docId)
    await waitFor(() => (reviewerDoc.provider as any).unsyncedChanges === 0, 'old reviewer doc', { timeoutMs: 10_000, intervalMs: 5 })
    applyTrackedEdits(reviewerDoc.doc, [{ fromA: ownerDoc.text.length, toA: ownerDoc.text.length, insert: ' LEGACY_SUGGESTION ' }], reviewer.id, Date.now())
    await waitFor(() => (reviewerDoc.provider as any).unsyncedChanges === 0, 'old reviewer ack', { timeoutMs: 10_000, intervalMs: 5 })
    await waitFor(() => ownerDoc.text.toString().includes('LEGACY_SUGGESTION'), 'old owner sees suggestion', { timeoutMs: 10_000, intervalMs: 20 })
    const chat = await json<any>(oldEnv, owner.jar, 'POST', `/projects/${projectId}/chat`, { content: 'Legacy chat message' })
    await ownerDoc.close(); await reviewerDoc.close()
    // Old collaborative edit + save persistence.
    const collabEdit = await connectCollab(oldEnv, editor.cookie(), projectId, docId)
    await waitFor(() => (collabEdit.provider as any).unsyncedChanges === 0, 'old edit doc', { timeoutMs: 10_000, intervalMs: 5 })
    collabEdit.doc.transact(() => collabEdit.text.insert(0, '% OLD_COLLAB_EDIT\n'))
    await waitFor(() => collabEdit.provider.unsyncedChanges === 0, 'old collab ack', { timeoutMs: 10_000, intervalMs: 5 })
    await collabEdit.close()
    await waitFor(async () => (await readSource(oldEnv, owner.jar, projectId, 'main.tex')).includes('OLD_COLLAB_EDIT'), 'old collab disk', { timeoutMs: 15_000, intervalMs: 20 })
    const oldCompile = await compile(oldEnv, owner.jar, projectId, {})
    let oldLog = false
    if (oldCompile.ok && oldCompile.body?.buildId) {
      const log = await api(oldEnv, owner.jar, 'GET', `/projects/${projectId}/builds/${oldCompile.body.buildId}/output.log`)
      oldLog = log.ok && (await log.text()).includes('OLD_VERSION_V3')
    }
    const oldReview = await json<any>(oldEnv, owner.jar, 'GET', `/projects/${projectId}/review`)
    const oldHistory = await historyVersions(oldEnv, owner.jar, projectId)
    const oldFilesBefore = await json<any>(oldEnv, owner.jar, 'GET', `/projects/${projectId}`)
    report.sections.legacySeed = {
      projectId, docId, v2: v2.versionId, v3: v3.versionId, label: label.name, threadId: thread.id, chatId: chat.id,
      oldCompile: { ok: oldCompile.ok, status: oldCompile.body?.status, elapsedMs: oldCompile.elapsedMs, logHasMarker: oldLog },
      reviewThreads: oldReview.threads.length, reviewChanges: oldReview.changes.length, historyVersions: oldHistory.versions.length,
      files: oldFilesBefore.files?.map((f: any) => f.path), engine: oldFilesBefore.project.engine,
    }
    check('v0.0.6 creates legacy accounts, project, files/binary, comments, chat, review, history and compiles', oldCompile.ok && oldCompile.body?.status === 'success' && oldLog && oldReview.threads.length >= 1 && oldReview.changes.length >= 1 && oldHistory.versions.length >= 2, report.sections.legacySeed)

    // Backup old instance with product WebDAV flow.
    const backupUrl = `${dav.containerUrl}/backups/`
    const oldBackupConfig = await api(oldEnv, admin.jar, 'PUT', '/admin/backup', { json: { url: backupUrl, username: 'upgrade', password: 'upgrade-webdav-password', encryptionPassword: 'Upgrade-Backup-Password-1', schedule: 'daily', hour: 3, timeZone: 'UTC', keep: 2 } })
    const oldBackupConfigText = await oldBackupConfig.text()
    const oldTest = await api(oldEnv, admin.jar, 'POST', '/admin/backup/test', { json: {} })
    const testText = await oldTest.text()
    const oldBackupStart = performance.now()
    const runRes = await api(oldEnv, admin.jar, 'POST', '/admin/backup/run')
    const runStart: any = await runRes.json().catch(() => ({}))
    let oldRun: any = null
    const deadline = Date.now() + 60_000
    while (Date.now() < deadline) {
      const st = await json<any>(oldEnv, admin.jar, 'GET', '/admin/backup')
      oldRun = st.runs.find((r: any) => r.id === runStart.id)
      if (oldRun && oldRun.status !== 'running') break
      await sleep(100)
    }
    const oldBackupBytes = oldRun?.file ? dav.files.get(`/backups/${oldRun.file}`) : undefined
    const oldBackupElapsed = Math.round(performance.now() - oldBackupStart)
    report.sections.legacyBackup = { configStatus: oldBackupConfig.status, configBody: oldBackupConfigText.slice(0, 120), testStatus: oldTest.status, testBody: testText.slice(0, 120), run: oldRun, elapsedMs: oldBackupElapsed, bytes: oldBackupBytes?.length ?? 0 }
    check('v0.0.6 encrypted backup succeeds', oldTest.ok && oldRun?.status === 'success' && /\.zip\.enc$/.test(oldRun.file ?? '') && !!oldBackupBytes, report.sections.legacyBackup)
    if (!oldBackupBytes || !oldRun?.file) throw new Error('old backup missing')
    backupHostPath = `/tmp/coltex-upgrade-legacy-${Date.now()}.zip.enc`
    await fs.writeFile(backupHostPath, oldBackupBytes)

    // Record migration count before upgrade.
    const pgBefore = await openPg(oldEnv)
    const migBefore = await pgBefore.query(`select count(*)::int as n from drizzle.__drizzle_migrations`).then(r => r.rows[0]?.n ?? null, () => null)
    await pgBefore.end()
    // Close any browser clients then upgrade images on the same data/DB.
    const stopOld = await waitOldStop(oldEnv)
    const upgradeStart = performance.now()
    await compose(oldEnv, ['up', '-d', '--no-build', '--pull', 'never', 'server', 'compiler'], { env: currentComposeEnv, timeout: 180_000 })
    await waitHealthy(oldEnv, 90_000)
    const upgradeMs = Math.round(performance.now() - upgradeStart)
    const pgAfter = await openPg(oldEnv)
    const migAfter = await pgAfter.query(`select count(*)::int as n from drizzle.__drizzle_migrations`).then(r => r.rows[0]?.n ?? null, () => null)
    const newColumn = await pgAfter.query(`select column_name from information_schema.columns where table_name='projects' and column_name='auto_root'`).then(r => r.rows.length > 0, () => false)
    await pgAfter.end()
    // Verify upgraded current server.
    const oldAdminCookieRes = await api(oldEnv, admin.jar, 'GET', '/projects')
    const afterAdmin = await signIn(oldEnv, admin.email, admin.password)
    const afterOwner = await signIn(oldEnv, owner.email, owner.password)
    const afterEditor = await signIn(oldEnv, editor.email, editor.password)
    const afterViewer = await signIn(oldEnv, viewer.email, viewer.password)
    const roles: Record<string, any> = {}
    for (const [name, u] of [['owner', afterOwner], ['editor', afterEditor], ['viewer', afterViewer]] as const) {
      const r = await api(oldEnv, u.jar, 'GET', `/projects/${projectId}`)
      roles[name] = { status: r.status, role: r.ok ? (await r.json() as any).role : null }
    }
    const afterTree = await json<any>(oldEnv, afterOwner.jar, 'GET', `/projects/${projectId}`)
    const afterMain = await readSource(oldEnv, afterOwner.jar, projectId, 'main.tex')
    const afterCh1 = await readSource(oldEnv, afterOwner.jar, projectId, 'chapters/ch1.tex')
    const afterBlob = Buffer.from(await (await getFile(oldEnv, afterOwner.jar, projectId, 'fig.bin')).arrayBuffer())
    const afterReview = await json<any>(oldEnv, afterOwner.jar, 'GET', `/projects/${projectId}/review`)
    const afterThread = afterReview.threads.find((t: any) => t.id === thread.id)
    const afterChat = await json<any>(oldEnv, afterOwner.jar, 'GET', `/projects/${projectId}/chat`)
    const afterHistory = await historyVersions(oldEnv, afterOwner.jar, projectId)
    const afterOldVersion = await json<any>(oldEnv, afterOwner.jar, 'GET', `/projects/${projectId}/history/${v3.versionId}/file?path=main.tex`)
    const afterLabels = afterHistory.versions.flatMap((v: any) => v.labels ?? []).map((l: any) => l.name)
    const afterCompileMarker = 'UPGRADED_COMPILE_' + Date.now()
    await putFile(oldEnv, afterOwner.jar, projectId, 'main.tex', article(afterCompileMarker))
    const afterCompile = await compile(oldEnv, afterOwner.jar, projectId, {})
    let afterCompileLog = false
    if (afterCompile.ok && afterCompile.body?.buildId) {
      const log = await api(oldEnv, afterOwner.jar, 'GET', `/projects/${projectId}/builds/${afterCompile.body.buildId}/output.log`)
      afterCompileLog = log.ok && (await log.text()).includes(afterCompileMarker)
    }
    const afterCollab = await connectCollab(oldEnv, afterEditor.cookie(), projectId, docId)
    await waitFor(() => (afterCollab.provider as any).unsyncedChanges === 0, 'upgraded collab sync', { timeoutMs: 15_000, intervalMs: 10 })
    afterCollab.doc.transact(() => afterCollab.text.insert(0, '% AFTER_UPGRADE_COLLAB\n'))
    await waitFor(() => afterCollab.provider.unsyncedChanges === 0, 'upgraded collab ack', { timeoutMs: 10_000, intervalMs: 5 })
    await afterCollab.close()
    await waitFor(async () => (await readSource(oldEnv, afterOwner.jar, projectId, 'main.tex')).includes('AFTER_UPGRADE_COLLAB'), 'upgraded collab disk', { timeoutMs: 15_000, intervalMs: 20 })
    const afterSnapshot = await json<any>(oldEnv, afterOwner.jar, 'POST', `/projects/${projectId}/history/commit`, { message: 'After upgrade' })
    // Repeat startup without resetting data.
    const repeatStop = await waitOldStop(oldEnv)
    const repeatStart = performance.now()
    await compose(oldEnv, ['up', '-d', '--no-build', 'server'], { env: currentComposeEnv, timeout: 120_000 })
    await waitHealthy(oldEnv, 60_000)
    const repeatStartMs = Math.round(performance.now() - repeatStart)
    const repeatOwner = await signIn(oldEnv, owner.email, owner.password)
    const repeatMain = await readSource(oldEnv, repeatOwner.jar, projectId, 'main.tex')
    const repeatHistory = await historyVersions(oldEnv, repeatOwner.jar, projectId)
    report.sections.upgrade = {
      stopOld, upgradeMs, migrationsBefore: migBefore, migrationsAfter: migAfter, newAutoRootColumn: newColumn,
      oldAdminCookieStatus: oldAdminCookieRes.status, adminLogin: !!afterAdmin.cookie(),
      roles, settings: { engine: afterTree.project.engine, spellCheckLanguage: afterTree.project.spellCheckLanguage, autoRoot: afterTree.project.autoRoot },
      files: { mainHasLegacyContent: afterMain.includes('OLD_VERSION_V3') && afterMain.includes('OLD_COLLAB_EDIT') && afterMain.includes('LEGACY_SUGGESTION'), ch1Ok: afterCh1 === 'Legacy chapter one.\n', blobEqual: afterBlob.equals(binary), treeFiles: afterTree.files.map((f: any) => f.path) },
      review: { threadRestored: !!afterThread, messages: afterThread?.messages?.map((m: any) => m.content), changes: afterReview.changes?.length },
      chat: afterChat.messages?.map((m: any) => m.content), history: { versions: afterHistory.versions.length, oldVersionFileOk: afterOldVersion.text?.includes('OLD_VERSION_V3'), labels: afterLabels, afterSnapshotCreated: afterSnapshot.created },
      compile: { ok: afterCompile.ok, status: afterCompile.body?.status, logHasMarker: afterCompileLog },
      collabEditPersisted: true,
      repeatStartup: { stop: repeatStop, startMs: repeatStartMs, dataIntact: repeatMain.includes('AFTER_UPGRADE_COLLAB') && repeatMain.includes(afterCompileMarker) && repeatHistory.versions.length >= afterHistory.versions.length + 1 },
    }
    const u = report.sections.upgrade
    const upgradeOk = migAfter !== null && migBefore !== null && migAfter >= migBefore && newColumn &&
      u.oldAdminCookieStatus === 200 && roles.owner.role === 'owner' && roles.editor.role === 'editor' && roles.viewer.role === 'viewer' &&
      u.settings.engine === 'xelatex' && u.files.mainHasLegacyContent && u.files.ch1Ok && u.files.blobEqual &&
      u.review.threadRestored && u.review.messages?.length === 2 && u.review.changes >= 1 &&
      u.chat.includes('Legacy chat message') && u.history.oldVersionFileOk && u.history.labels.includes('legacy-label') && afterSnapshot.created &&
      u.compile.ok && u.compile.status === 'success' && u.compile.logHasMarker &&
      u.repeatStartup.dataIntact
    check('normal upgrade v0.0.6 -> current applies migrations and preserves accounts/roles/files/review/chat/history/compile/collab', upgradeOk, u)

    // ------------------------------------ rollback to old version from backup
    await resetStack(targetEnv, oldComposeEnv)
    await waitOldStop(targetEnv)
    const backupName = path.basename(backupHostPath)
    await fs.copyFile(backupHostPath, path.join(targetEnv.dataDir, 'data', backupName))
    await fs.chmod(path.join(targetEnv.dataDir, 'data', backupName), 0o644)
    const oldRestore = await restoreCli(targetEnv, oldComposeEnv, backupName, 'Upgrade-Backup-Password-1')
    let oldStartMs: number | null = null
    if (oldRestore.code === 0) {
      const t = performance.now()
      await compose(targetEnv, ['start', 'server'], { env: oldComposeEnv, timeout: 60_000 })
      await waitHealthy(targetEnv, 60_000)
      oldStartMs = Math.round(performance.now() - t)
    }
    let rollbackVerify: any = null
    if (oldRestore.code === 0) {
      const cookieOnTarget = await api(targetEnv, admin.jar, 'GET', '/projects')
      const tOwner = await signIn(targetEnv, owner.email, owner.password)
      const tMain = await readSource(targetEnv, tOwner.jar, projectId, 'main.tex')
      const tBlob = Buffer.from(await (await getFile(targetEnv, tOwner.jar, projectId, 'fig.bin')).arrayBuffer())
      const tReview = await json<any>(targetEnv, tOwner.jar, 'GET', `/projects/${projectId}/review`)
      const tChat = await json<any>(targetEnv, tOwner.jar, 'GET', `/projects/${projectId}/chat`)
      const tHistory = await historyVersions(targetEnv, tOwner.jar, projectId)
      const tCompile = await compile(targetEnv, tOwner.jar, projectId, {})
      rollbackVerify = {
        oldAdminCookieStatus: cookieOnTarget.status, mainRestored: tMain.includes('OLD_VERSION_V3'), blobEqual: tBlob.equals(binary),
        reviewThreads: tReview.threads.length, reviewChanges: tReview.changes.length, chat: tChat.messages?.map((m: any) => m.content),
        historyVersions: tHistory.versions.length, compileStatus: tCompile.body?.status, restoreMs: oldRestore.elapsedMs, startMs: oldStartMs,
      }
      // Upgrade restored old instance to current version and verify it remains usable.
      await waitOldStop(targetEnv)
      const tUpgrade = performance.now()
      await compose(targetEnv, ['up', '-d', '--no-build', 'server', 'compiler'], { env: currentComposeEnv, timeout: 180_000 })
      await waitHealthy(targetEnv, 90_000)
      const tOwner2 = await signIn(targetEnv, owner.email, owner.password)
      const tMain2 = await readSource(targetEnv, tOwner2.jar, projectId, 'main.tex')
      const tCompile2 = await compile(targetEnv, tOwner2.jar, projectId, {})
      rollbackVerify.afterUpgradeToCurrent = { upgradeMs: Math.round(performance.now() - tUpgrade), dataIntact: tMain2.includes('OLD_VERSION_V3'), compileStatus: tCompile2.body?.status }
    }
    report.sections.rollback = { restore: oldRestore, verify: rollbackVerify }
    const rv = rollbackVerify
    check('old encrypted backup restores into fresh v0.0.6 instance, preserves data/compile, and restored instance upgrades to current', oldRestore.code === 0 && rv?.oldAdminCookieStatus === 200 && rv?.mainRestored && rv?.blobEqual && rv?.reviewThreads >= 1 && rv?.chat.includes('Legacy chat message') && rv?.historyVersions >= 2 && rv?.compileStatus === 'success' && rv?.afterUpgradeToCurrent?.dataIntact && rv?.afterUpgradeToCurrent?.compileStatus === 'success', report.sections.rollback)
  } catch (err) {
    report.errors.push(String((err as Error).stack ?? err))
    console.error('UNEXPECTED ERROR', err)
  } finally {
    await compose(oldEnv, ['down', '-v', '--remove-orphans'], { allowFailure: true, env: currentComposeEnv, timeout: 90_000 }).catch(() => {})
    await compose(targetEnv, ['down', '-v', '--remove-orphans'], { allowFailure: true, env: currentComposeEnv, timeout: 90_000 }).catch(() => {})
    await fs.rm(oldEnv.dataDir, { recursive: true, force: true }).catch(() => {})
    await fs.rm(targetEnv.dataDir, { recursive: true, force: true }).catch(() => {})
    await dav.close().catch(() => {})
    report.finishedAt = new Date().toISOString()
    report.ok = report.errors.length === 0 && report.checks.every((c: any) => c.ok)
    await fs.writeFile(outFile, JSON.stringify(report, null, 2))
    console.log(JSON.stringify({ ok: report.ok, outFile, checks: report.checks.length, failed: report.checks.filter((c: any) => !c.ok).map((c: any) => c.name), errors: report.errors.length }))
    setTimeout(() => process.exit(report.ok ? 0 : 1), 50).unref()
    process.exit(report.ok ? 0 : 1)
  }
}

await main()
