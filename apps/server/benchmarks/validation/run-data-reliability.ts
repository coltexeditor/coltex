// Data reliability validation against a disposable, real validation stack.
// Covers autosave semantics, Yjs/DB/file consistency, conflict/merge,
// offline rejoin, comments/tracked changes, history restore and Git integrity.
// Does not modify production business code or the preview stack.
import fs from 'node:fs/promises'
import { legacyUpdates } from '../../../../packages/review/test/legacy-updates.ts'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import * as Y from 'yjs'
import { baseText, relPos, TEXT_KEY, applyTrackedEdits, changesMap, commentsMap, resolveReview } from '@coltex/review'
import {
  addMember, api, applyReviewTrackedEdit, commitHistory, compile, connectCollab, createCommentFromDoc, createProject,
  diskExists, getFile, historyVersions, inviteUser, json, makeArticle, makeText, newJar, openPg, parseFlags,
  putFile, readDiskFile, readSource, resolveDoc, round, setupAdmin, signIn, sleep, stats, storedDocText, valEnv, waitFor,
} from './lib.ts'

const execFileAsync = promisify(execFile)
const { flags } = parseFlags()
const env = valEnv()
const outFile = flags.out ?? '/tmp/coltex-validation-data-reliability.json'
const report: any = {
  base: env.base, project: env.project, dataDir: env.dataDir, startedAt: new Date().toISOString(),
  checks: [] as Array<{ name: string; ok: boolean; detail: any }>,
  sections: {} as Record<string, any>, errors: [] as string[],
}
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
async function waitUnsynced(provider: any, timeoutMs = 15_000) {
  await waitFor(() => (provider.unsyncedChanges ?? 0) === 0, 'server ack', { timeoutMs, intervalMs: 2 })
}

async function main() {
  const admin = await setupAdmin(env)
  const runId = Date.now()
  const owner = await inviteUser(env, admin, 'owner+' + runId + '@validation.test', 'Correct-horse-2', { name: 'Owner' })
  const editor = await inviteUser(env, admin, 'editor+' + runId + '@validation.test', 'Correct-horse-3', { name: 'Editor' })
  const reviewer = await inviteUser(env, admin, 'reviewer+' + runId + '@validation.test', 'Correct-horse-4', { name: 'Reviewer' })
  const viewer = await inviteUser(env, admin, 'viewer+' + runId + '@validation.test', 'Correct-horse-5', { name: 'Viewer' })
  const pg = await openPg(env)

  try {
    // ---------------------------------------------------------------- semantics
    const semanticsProject = await createProject(env, owner.jar, 'Reliability autosave', {
      'main.tex': makeArticle(3) + '\n' + makeText(100 * 1024),
      'dir/notes.tex': 'Notes base\n',
    })
    await addMember(env, owner, semanticsProject, editor, 'editor')
    await addMember(env, owner, semanticsProject, reviewer, 'reviewer')
    await addMember(env, owner, semanticsProject, viewer, 'viewer')
    const docId = await resolveDoc(env, owner.jar, semanticsProject, 'main.tex')
    const client = await connectCollab(env, owner.cookie(), semanticsProject, docId)
    await waitUnsynced(client.provider)

    // 1) Single edit, stop, measure ack vs disk vs DB.
    const token1 = 'AUTOSAVE_SINGLE_' + Date.now()
    const t1 = performance.now()
    client.doc.transact(() => client.text.insert(0, `% ${token1}\n`))
    await waitUnsynced(client.provider)
    const ackMs = round(performance.now() - t1)
    const expectedSingle = client.text.toString()
    let receiptMs: number | undefined
    client.provider.on('stateless', ({ payload }: { payload: string }) => {
      if (payload === 'coltex/saved:1') receiptMs = round(performance.now() - t1)
    })
    client.provider.sendStateless('coltex/watch:1')
    await waitFor(() => receiptMs !== undefined, 'durable receipt', { timeoutMs: 15_000, intervalMs: 10 })
    const exactAtReceipt = (await readDiskFile(env, semanticsProject, 'main.tex')).toString() === expectedSingle &&
      await storedDocText(pg, docId) === expectedSingle
    await waitFor(() => diskHas(semanticsProject, 'main.tex', token1), 'disk save single', { timeoutMs: 15_000, intervalMs: 20 })
    const diskMs = round(performance.now() - t1)
    await waitFor(() => dbHas(pg, docId, token1), 'DB state single', { timeoutMs: 15_000, intervalMs: 20 })
    const dbMs = round(performance.now() - t1)
    report.sections.singleEdit = { ackMs, receiptMs, diskVerifiedMs: diskMs, dbVerifiedMs: dbMs, exactAtReceipt }
    check('durable receipt covers exact disk and DB contents', exactAtReceipt, report.sections.singleEdit)

    // 2) Continuous typing for 13s at 250ms intervals: observe ack vs durable save and forced maxDebounce.
    const continuousStart = performance.now()
    const samples: Array<{ atMs: number; ackMs: number; diskAfterMs: number | null; dbAfterMs: number | null }> = []
    const stopAt = Date.now() + 13_000
    let seq = 0
    while (Date.now() < stopAt) {
      const tok = `CONT_${seq++}_${Date.now()}`
      const sent = performance.now()
      client.doc.transact(() => client.text.insert(client.text.length, ` ${tok}`))
      await waitUnsynced(client.provider)
      const ack = round(performance.now() - sent)
      samples.push({ atMs: round(performance.now() - continuousStart), ackMs: ack, diskAfterMs: null, dbAfterMs: null })
      await sleep(250)
    }
    const continuousStop = performance.now()
    // Last edit token must eventually be persisted; also inspect when earlier samples reached disk.
    const lastTokens = [`CONT_${seq - 1}`]
    await waitFor(() => diskHas(semanticsProject, 'main.tex', lastTokens[0]!), 'disk save continuous final', { timeoutMs: 15_000, intervalMs: 20 })
    const continuousFinalMs = round(performance.now() - continuousStop)
    await waitFor(() => dbHas(pg, docId, lastTokens[0]!), 'DB state continuous final', { timeoutMs: 15_000, intervalMs: 20 })
    const continuousFinalDbMs = round(performance.now() - continuousStop)
    // The maxDebounce (10s) should have persisted something during the 13s typing session.
    const midToken = 'CONT_5_'
    const midHasDisk = await diskHas(semanticsProject, 'main.tex', midToken)
    report.sections.continuousTyping = {
      durationMs: round(continuousStop - continuousStart), edits: seq,
      ackMs: stats(samples.map(s => s.ackMs)),
      finalAckToDiskMs: continuousFinalMs, finalAckToDbMs: continuousFinalDbMs,
      forcedMidSessionDiskSaveObserved: midHasDisk,
      note: 'Default persistence debounce is 2s, maxDebounce 10s; ack is only server receipt',
    }
    check('continuous typing: ack stays fast while disk/DB lag is bounded by debounce', samples.length >= 40 && continuousFinalMs < 15_000, report.sections.continuousTyping)

    // 3) Close page immediately after ack (browser close before debounce).
    const closeProject = await createProject(env, owner.jar, 'Reliability close', { 'main.tex': makeText(20 * 1024) })
    const closeDoc = await resolveDoc(env, owner.jar, closeProject, 'main.tex')
    const closeClient = await connectCollab(env, owner.cookie(), closeProject, closeDoc)
    await waitUnsynced(closeClient.provider)
    const closeToken = 'CLOSE_AFTER_ACK_' + Date.now()
    const closeStart = performance.now()
    closeClient.doc.transact(() => closeClient.text.insert(0, `% ${closeToken}\n`))
    await waitUnsynced(closeClient.provider)
    const closeAckMs = round(performance.now() - closeStart)
    await closeClient.close()
    await waitFor(() => diskHas(closeProject, 'main.tex', closeToken), 'disk after immediate close', { timeoutMs: 15_000, intervalMs: 20 })
    const closeDiskMs = round(performance.now() - closeStart)
    await waitFor(() => dbHas(pg, closeDoc, closeToken), 'DB after immediate close', { timeoutMs: 15_000, intervalMs: 20 })
    const closeDbMs = round(performance.now() - closeStart)
    report.sections.closeImmediately = { ackMs: closeAckMs, ackToDiskMs: closeDiskMs, ackToDbMs: closeDbMs }
    check('closing page right after ack still reaches disk/DB', closeDiskMs < 10_500, report.sections.closeImmediately)

    // 4) Switching file/closing doc provider right after ack.
    const switchProject = await createProject(env, owner.jar, 'Reliability switch', { 'main.tex': makeText(20 * 1024), 'other.tex': 'Other file\n' })
    const switchDoc = await resolveDoc(env, owner.jar, switchProject, 'main.tex')
    const switchClient = await connectCollab(env, owner.cookie(), switchProject, switchDoc)
    await waitUnsynced(switchClient.provider)
    const switchToken = 'SWITCH_AFTER_ACK_' + Date.now()
    const switchStart = performance.now()
    switchClient.doc.transact(() => switchClient.text.insert(0, `% ${switchToken}\n`))
    await waitUnsynced(switchClient.provider)
    await switchClient.close()
    // Open another file immediately (simulates switching files).
    const otherDoc = await resolveDoc(env, owner.jar, switchProject, 'other.tex')
    const otherClient = await connectCollab(env, owner.cookie(), switchProject, otherDoc)
    await otherClient.close()
    await waitFor(() => diskHas(switchProject, 'main.tex', switchToken), 'disk after file switch', { timeoutMs: 15_000, intervalMs: 20 })
    const switchDiskMs = round(performance.now() - switchStart)
    report.sections.switchFile = { ackToDiskMs: switchDiskMs }
    check('switching files after ack persists previous file', switchDiskMs < 10_500, report.sections.switchFile)

    // 5) Compile and history snapshot force flush and must include the latest edit.
    const compileProject = await createProject(env, owner.jar, 'Reliability compile', {
      'main.tex': makeArticle(2).replace('\\end{document}', '\\input{notes.tex}\n\\end{document}'),
      'notes.tex': makeText(24 * 1024).replaceAll('中文', 'CN'),
    })
    const notesDoc = await resolveDoc(env, owner.jar, compileProject, 'notes.tex')
    const compileClient = await connectCollab(env, owner.cookie(), compileProject, notesDoc)
    await waitUnsynced(compileClient.provider)
    const compileToken = 'COMPILE_LATEST_' + Date.now()
    compileClient.doc.transact(() => compileClient.text.insert(0, `% ${compileToken}\n\\typeout{${compileToken}}\n`))
    await waitUnsynced(compileClient.provider)
    const compileStart = performance.now()
    const compiled = await compile(env, owner.jar, compileProject)
    const compileMs = round(performance.now() - compileStart)
    const diskAtCompile = await diskHas(compileProject, 'notes.tex', compileToken)
    const dbAtCompile = await dbHas(pg, notesDoc, compileToken)
    let logHasToken = false
    if (compiled.ok && compiled.body?.buildId) {
      const logRes = await api(env, owner.jar, 'GET', `/projects/${compileProject}/builds/${compiled.body.buildId}/output.log`)
      if (logRes.ok) logHasToken = (await logRes.text()).includes(compileToken)
    }
    // Snapshot after another edit forces flush and records the edit.
    const snapToken = 'SNAPSHOT_LATEST_' + Date.now()
    compileClient.doc.transact(() => compileClient.text.insert(0, `% ${snapToken}\n`))
    await waitUnsynced(compileClient.provider)
    const commit = await commitHistory(env, owner.jar, compileProject, 'validation snapshot')
    const hist = await historyVersions(env, owner.jar, compileProject)
    const snapshotVersion = hist.versions.find(v => v.id === commit.versionId)
    const snapRes = await api(env, owner.jar, 'GET', `/projects/${compileProject}/history/${commit.versionId}/file?path=notes.tex`)
    const snapHas = snapRes.ok && (await snapRes.text()).includes(snapToken)
    await compileClient.close()
    report.sections.flushTriggers = { compile: { ...compiled, compileMs, diskAtCompile, dbAtCompile, logHasToken }, snapshot: { versionId: commit.versionId, created: commit.created, versionPresent: !!snapshotVersion, fileHasToken: snapHas } }
    check('compile flushes latest edit to disk/DB and TeX log', compiled.ok && compiled.body?.status === 'success' && diskAtCompile && dbAtCompile && logHasToken, report.sections.flushTriggers.compile)
    check('history snapshot flushes latest edit into version', commit.created && snapHas, report.sections.flushTriggers.snapshot)

    // ------------------------------------------------------------ consistency
    const consProject = await createProject(env, owner.jar, 'Reliability consistency', {
      'main.tex': makeArticle(2).replace('\\end{document}', '\\input{shared.tex}\n\\end{document}'),
      'shared.tex': makeText(24 * 1024),
      'fig.bin': Buffer.from([0, 1, 2, 3, 255, 254, 10, 13, 65, 66]),
    })
    await addMember(env, owner, consProject, editor, 'editor')
    await addMember(env, owner, consProject, reviewer, 'reviewer')
    const sharedDoc = await resolveDoc(env, owner.jar, consProject, 'shared.tex')
    const cA = await connectCollab(env, owner.cookie(), consProject, sharedDoc)
    const cB = await connectCollab(env, editor.cookie(), consProject, sharedDoc)
    await waitUnsynced(cA.provider)
    await waitUnsynced(cB.provider)

    // Concurrent edits at the same position and multi-byte/IME-like text.
    const edge = '中文边界🙂éΩ\n'
    const aText = 'CONCURRENT_A_' + Date.now() + edge
    const bText = 'CONCURRENT_B_' + Date.now()
    cA.doc.transact(() => cA.text.insert(0, aText))
    cB.doc.transact(() => cB.text.insert(0, bText))
    await waitUnsynced(cA.provider)
    await waitUnsynced(cB.provider)
    const convergeDeadline = Date.now() + 10_000
    while (cA.text.toString() !== cB.text.toString() && Date.now() < convergeDeadline) await sleep(20)
    const expectedConcurrent = cA.text.toString()
    const convOk = expectedConcurrent.includes(aText) && expectedConcurrent.includes(bText) && cA.text.toString() === cB.text.toString()
    await waitFor(() => diskHas(consProject, 'shared.tex', bText), 'disk concurrent merge', { timeoutMs: 15_000, intervalMs: 20 })
    await waitFor(async () => ((await storedDocText(pg, sharedDoc)) ?? '').includes(bText), 'DB concurrent merge', { timeoutMs: 15_000, intervalMs: 20 })
    const diskConcurrent = await readDiskFile(env, consProject, 'shared.tex')
    const dbConcurrent = await storedDocText(pg, sharedDoc)
    const apiConcurrent = await readSource(env, owner.jar, consProject, 'shared.tex')
    const sourcesRes = await json<any>(env, owner.jar, 'GET', `/projects/${consProject}/sources?include=tex`)
    const sourcesHas = sourcesRes.files?.find((f: any) => f.path === 'shared.tex')?.content === expectedConcurrent
    report.sections.concurrentSamePosition = { converged: convOk, exactBytes: Buffer.from(expectedConcurrent).toString('base64').slice(0, 40) + '…', diskEquals: diskConcurrent.toString('utf8') === expectedConcurrent, dbEquals: dbConcurrent === expectedConcurrent, apiEquals: apiConcurrent === expectedConcurrent, sourcesEquals: sourcesHas }
    check('concurrent edits at same position converge across clients/disk/DB/API/sources', convOk && diskConcurrent.toString('utf8') === expectedConcurrent && dbConcurrent === expectedConcurrent && apiConcurrent === expectedConcurrent && sourcesHas, report.sections.concurrentSamePosition)

    // Undo and redo.
    const undoManager = new Y.UndoManager(cA.text)
    const undoToken = 'UNDO_REDO_' + Date.now()
    cA.doc.transact(() => cA.text.insert(cA.text.length, undoToken))
    undoManager.stopCapturing()
    await waitUnsynced(cA.provider)
    const afterInsert = cA.text.toString()
    undoManager.undo()
    await waitUnsynced(cA.provider)
    const afterUndo = cA.text.toString()
    undoManager.redo()
    await waitUnsynced(cA.provider)
    const afterRedo = cA.text.toString()
    await waitFor(() => diskHas(consProject, 'shared.tex', undoToken), 'disk after redo', { timeoutMs: 15_000, intervalMs: 20 })
    report.sections.undoRedo = { inserted: afterInsert.endsWith(undoToken), undone: !afterUndo.endsWith(undoToken) && afterUndo === afterInsert.slice(0, -undoToken.length), redone: afterRedo.endsWith(undoToken) }
    check('undo and redo converge and persist', report.sections.undoRedo.inserted && report.sections.undoRedo.undone && report.sections.undoRedo.redone, report.sections.undoRedo)

    // Large paste (64KB) then 1MiB full replacement on a separate file.
    const pasteToken = 'PASTE_START_' + Date.now() + '_' + 'X'.repeat(64 * 1024) + '_PASTE_END'
    cA.doc.transact(() => cA.text.insert(0, pasteToken + '\n'))
    await waitUnsynced(cA.provider)
    await waitFor(() => diskHas(consProject, 'shared.tex', 'PASTE_END'), 'disk large paste', { timeoutMs: 15_000, intervalMs: 20 })
    const pasteOk = (await readSource(env, owner.jar, consProject, 'shared.tex')).includes(pasteToken)
    check('64 KiB paste is preserved exactly', pasteOk, { chars: pasteToken.length })
    await cB.close()

    const bigProject = await createProject(env, owner.jar, 'Reliability 1MiB replace', { 'big.tex': makeText(1024 * 1024) })
    const bigDoc = await resolveDoc(env, owner.jar, bigProject, 'big.tex')
    const bigClient = await connectCollab(env, owner.cookie(), bigProject, bigDoc)
    await waitUnsynced(bigClient.provider)
    const replacement = '% REPLACEMENT_START\n' + makeText(1024 * 1024, 'Replaced') + '\n% REPLACEMENT_END\n'
    const replaceStart = performance.now()
    bigClient.doc.transact(() => {
      bigClient.text.delete(0, bigClient.text.length)
      bigClient.text.insert(0, replacement)
    })
    await waitUnsynced(bigClient.provider, 30_000)
    const replaceAckMs = round(performance.now() - replaceStart)
    await waitFor(async () => {
      const disk = await readDiskFile(env, bigProject, 'big.tex')
      return disk.toString('utf8') === replacement
    }, '1MiB replacement disk exact', { timeoutMs: 30_000, intervalMs: 50 })
    const replaceDiskMs = round(performance.now() - replaceStart)
    await waitFor(async () => (await storedDocText(pg, bigDoc)) === replacement, '1MiB replacement DB exact', { timeoutMs: 30_000, intervalMs: 50 })
    const replaceDbMs = round(performance.now() - replaceStart)
    const replaceDownload = await getFile(env, owner.jar, bigProject, 'big.tex')
    const replaceDownloadOk = replaceDownload.ok && (await replaceDownload.text()) === replacement
    report.sections.fullReplace1MiB = { bytes: Buffer.byteLength(replacement), ackMs: replaceAckMs, diskExactMs: replaceDiskMs, dbExactMs: replaceDbMs, apiExact: replaceDownloadOk }
    check('1 MiB full replacement reaches disk/DB/API exactly', replaceDownloadOk && replaceDiskMs < 15_000, report.sections.fullReplace1MiB)
    await bigClient.close()

    // Rename open file, then delete/recreate same name; no old content resurrection.
    const renameProject = await createProject(env, owner.jar, 'Reliability rename delete', { 'doc.tex': 'ORIGINAL_DOC_CONTENT\n' })
    const renameDoc = await resolveDoc(env, owner.jar, renameProject, 'doc.tex')
    const renameClient = await connectCollab(env, owner.cookie(), renameProject, renameDoc)
    await waitUnsynced(renameClient.provider)
    await json(env, owner.jar, 'POST', `/projects/${renameProject}/move`, { from: 'doc.tex', to: 'moved/doc.tex' })
    renameClient.doc.transact(() => renameClient.text.insert(0, '% after move\n'))
    await waitFor(() => diskHas(renameProject, 'moved/doc.tex', 'after move'), 'moved path write', { timeoutMs: 15_000, intervalMs: 20 })
    await sleep(2500)
    const oldRecreatedAfterMove = await diskExists(env, renameProject, 'doc.tex')
    await renameClient.close()
    // Delete open doc then try to edit stale client; must not recreate.
    const delClient = await connectCollab(env, owner.cookie(), renameProject, renameDoc)
    await waitUnsynced(delClient.provider)
    await api(env, owner.jar, 'DELETE', `/projects/${renameProject}/files/moved/doc.tex`)
    delClient.doc.transact(() => delClient.text.insert(0, '% stale edit after delete\n'))
    await sleep(2500)
    const recreatedAfterDelete = await diskExists(env, renameProject, 'moved/doc.tex')
    await delClient.close()
    // Recreate same path with new content; old content must not return.
    await putFile(env, owner.jar, renameProject, 'moved/doc.tex', 'RECREATED_NEW_CONTENT\n', { create: true })
    await waitFor(async () => (await readSource(env, owner.jar, renameProject, 'moved/doc.tex')).startsWith('RECREATED_NEW_CONTENT'), 'recreated content', { timeoutMs: 10_000, intervalMs: 50 })
    await sleep(2500)
    const afterRecreate = await readSource(env, owner.jar, renameProject, 'moved/doc.tex')
    report.sections.renameDeleteRecreate = { oldPathNotRecreatedAfterMove: !oldRecreatedAfterMove, pathNotRecreatedByStaleEditorAfterDelete: !recreatedAfterDelete, recreatedClean: afterRecreate === 'RECREATED_NEW_CONTENT\n', recreatedSnippet: afterRecreate.slice(0, 80) }
    check('rename/delete/recreate does not resurrect old path or content', !oldRecreatedAfterMove && !recreatedAfterDelete && afterRecreate === 'RECREATED_NEW_CONTENT\n', report.sections.renameDeleteRecreate)

    // Old client offline rejoin merges without duplication.
    const offlineProject = await createProject(env, owner.jar, 'Reliability offline', { 'main.tex': makeArticle(2) + '\n' + makeText(12 * 1024) })
    await addMember(env, owner, offlineProject, editor, 'editor')
    const offlineDoc = await resolveDoc(env, owner.jar, offlineProject, 'main.tex')
    const staleDoc = new Y.Doc()
    const staleInitial = await connectCollabExistingDoc(env, owner.cookie(), offlineProject, offlineDoc, staleDoc)
    await waitUnsynced(staleInitial.provider)
    staleInitial.provider.destroy() // provider offline; keep the old Y.Doc in memory
    const fresh = await connectCollab(env, editor.cookie(), offlineProject, offlineDoc)
    await waitUnsynced(fresh.provider)
    fresh.text.insert(0, '% ONLINE_EDIT_WHILE_OTHER_OFFLINE\n')
    await waitUnsynced(fresh.provider)
    await waitFor(() => diskHas(offlineProject, 'main.tex', 'ONLINE_EDIT_WHILE_OTHER_OFFLINE'), 'online edit flush', { timeoutMs: 15_000, intervalMs: 20 })
    const rejoined = await connectCollab(env, owner.cookie(), offlineProject, offlineDoc)
    await waitUnsynced(rejoined.provider)
    // Add an offline local change to stale doc, then connect it.
    staleDoc.transact(() => staleDoc.getText(TEXT_KEY).insert(0, '% STALE_OFFLINE_EDIT\n'))
    const staleProvider = await connectCollabExistingDoc(env, owner.cookie(), offlineProject, offlineDoc, staleDoc)
    await waitUnsynced(staleProvider.provider)
    await waitFor(() => staleProvider.text.toString().includes('STALE_OFFLINE_EDIT') && staleProvider.text.toString().includes('ONLINE_EDIT_WHILE_OTHER_OFFLINE'), 'offline rejoin merge', { timeoutMs: 10_000, intervalMs: 50 })
    await waitFor(() => diskHas(offlineProject, 'main.tex', 'STALE_OFFLINE_EDIT'), 'offline merge disk', { timeoutMs: 15_000, intervalMs: 20 })
    const offlineText = await readSource(env, owner.jar, offlineProject, 'main.tex')
    const docClassCount = offlineText.split('\\documentclass').length - 1
    report.sections.offlineRejoin = { mergedBoth: offlineText.includes('ONLINE_EDIT_WHILE_OTHER_OFFLINE') && offlineText.includes('STALE_OFFLINE_EDIT'), documentClassOccurrences: docClassCount }
    check('stale offline client rejoins and merges without duplication', report.sections.offlineRejoin.mergedBoth && docClassCount === 1, report.sections.offlineRejoin)
    await staleProvider.close()
    await fresh.close()
    await rejoined.close()

    // Comments and tracked changes: anchors shift, accept/reject use correct ids, undo works.
    const reviewProject = await createProject(env, owner.jar, 'Reliability review', { 'main.tex': makeText(8 * 1024) })
    await addMember(env, owner, reviewProject, editor, 'editor')
    await addMember(env, owner, reviewProject, reviewer, 'reviewer')
    const reviewDoc = await resolveDoc(env, owner.jar, reviewProject, 'main.tex')
    const ownerClient = await connectCollab(env, owner.cookie(), reviewProject, reviewDoc)
    const reviewerClient = await connectCollab(env, reviewer.cookie(), reviewProject, reviewDoc)
    await waitUnsynced(ownerClient.provider)
    await waitUnsynced(reviewerClient.provider)
    const commentThread = await createCommentFromDoc(env, owner.jar, reviewProject, reviewDoc, 'Validate comment anchor', 0, 8, ownerClient.doc)
    // Insert tracked suggestion by reviewer at offset 50.
    applyTrackedEdits(reviewerClient.doc, [{ fromA: 50, toA: 50, insert: 'REVIEWER_SUGGESTION_1' }], reviewer.id, Date.now())
    applyTrackedEdits(reviewerClient.doc, [{ fromA: 120, toA: 120, insert: 'REVIEWER_SUGGESTION_2' }], reviewer.id, Date.now())
    await waitUnsynced(reviewerClient.provider)
    await waitFor(() => ownerClient.text.toString().includes('REVIEWER_SUGGESTION_1'), 'owner receives reviewer suggestion', { timeoutMs: 10_000, intervalMs: 20 })
    // Owner inserts text before the comment anchor and before suggestions; offsets must shift.
    ownerClient.doc.transact(() => ownerClient.text.insert(0, 'PREFIX '))
    await waitUnsynced(ownerClient.provider)
    await sleep(300)
    const reviewState = await json<any>(env, owner.jar, 'GET', `/projects/${reviewProject}/review`)
    const thread = reviewState.threads.find((t: any) => t.id === commentThread.id)
    const suggestions = reviewState.changes.filter((c: any) => c.text.includes('REVIEWER_SUGGESTION'))
    const previewChanges = resolveReview(ownerClient.doc).changes.length
    const reviewMatches = !!thread && thread.quote.length > 0 && typeof thread.line === 'number' && suggestions.length === 2 && reviewState.changes.length === 2
    // Accept first suggestion by id, reject second, then undo the accept.
    const accept = await json<any>(env, owner.jar, 'POST', `/projects/${reviewProject}/review/changes/accept`, { ids: [suggestions[0].id] })
    const afterAcceptText = ownerClient.text.toString()
    const reject = await json<any>(env, editor.jar, 'POST', `/projects/${reviewProject}/review/changes/reject`, { ids: [suggestions[1].id] })
    await sleep(200)
    const finalReview = await json<any>(env, owner.jar, 'GET', `/projects/${reviewProject}/review`)
    const undo = accept.undoId ? await json<any>(env, owner.jar, 'POST', `/projects/${reviewProject}/review/changes/undo`, { undoId: accept.undoId }) : null
    await waitFor(async () => (await json<any>(env, owner.jar, 'GET', `/projects/${reviewProject}/review`)).changes.length >= 1, 'undo restore suggestion', { timeoutMs: 10_000, intervalMs: 50 })
    const finalText = await readSource(env, owner.jar, reviewProject, 'main.tex')
    const afterUndoReview = await json<any>(env, owner.jar, 'GET', `/projects/${reviewProject}/review`)
    const proposalOk = finalText.includes('PREFIX ') && finalText.includes('REVIEWER_SUGGESTION_1') && !finalText.includes('REVIEWER_SUGGESTION_2')
    const commentPersist = (await api(env, owner.jar, 'GET', `/projects/${reviewProject}/review`)).ok
    report.sections.reviewFlow = {
      commentThreadCreated: !!thread, reviewMatches, threadQuote: thread?.quote, threadLine: thread?.line,
      suggestions: suggestions.length, previewChanges, accept, reject, finalRemaining: finalReview.changes.length,
      undoCount: undo?.count, afterUndoRemaining: afterUndoReview.changes.length,
      textHasPrefix: finalText.includes('PREFIX '), proposalOk, commentPersist,
    }
    // Note: rejected deletion may not be in text; accepted suggestion remains in text until undo. Verify at least accept/reject counts.
    check('comment anchor shifts and tracked change accept/reject/undo stay consistent', reviewMatches && accept.count === 1 && reject.count === 1 && undo?.count === 1 && proposalOk && commentPersist && afterUndoReview.changes.length === 1, report.sections.reviewFlow)
    await ownerClient.close()
    await reviewerClient.close()
    // Both mirroring layers must survive path type changes without a clean build.
    const swap = await createProject(env, owner.jar, 'Source swap', { 'main.tex': makeArticle(1), part: 'original' })
    const builds = [await compile(env, owner.jar, swap)]
    if (!(await api(env, owner.jar, 'DELETE', '/projects/' + swap + '/files/part')).ok) throw new Error('Delete source failed')
    await putFile(env, owner.jar, swap, 'part/entry.tex', 'inside')
    await putFile(env, owner.jar, swap, 'main.tex', '\\documentclass{article}\n\\begin{document}\n\\include{part/entry}\n\\end{document}\n')
    builds.push(await compile(env, owner.jar, swap))
    await putFile(env, owner.jar, swap, 'main.tex', makeArticle(1))
    if (!(await api(env, owner.jar, 'DELETE', '/projects/' + swap + '/folders/part')).ok) throw new Error('Delete folder failed')
    await putFile(env, owner.jar, swap, 'part', 'restored')
    builds.push(await compile(env, owner.jar, swap))
    check('incremental compile survives file and directory swaps', builds.every(b => b.ok && b.body?.status === 'success'),
      { results: builds.map(b => b.body?.status ?? b.status) })

    await json(env, owner.jar, 'POST', '/projects/' + swap + '/folders', { path: 'empty/a/b' })
    const emptyBuild = await compile(env, owner.jar, swap)
    if (!(await api(env, owner.jar, 'DELETE', '/projects/' + swap + '/folders/empty')).ok) throw Error('Delete nested folder failed')
    await putFile(env, owner.jar, swap, 'empty', 'flat')
    const flatBuild = await compile(env, owner.jar, swap)
    check('nested empty folders can become a source file', [emptyBuild, flatBuild].every(b => b.ok && b.body?.status === 'success') &&
      await readSource(env, owner.jar, swap, 'empty') === 'flat')

    const bytes = Buffer.from([99, 97, 102, 233])
    await putFile(env, owner.jar, swap, 'old.bib', bytes)
    const oldId = await resolveDoc(env, owner.jar, swap, 'old.bib')
    let refused = false
    try { await (await connectCollab(env, owner.cookie(), swap, oldId, { timeoutMs: 3000 })).close() }
    catch (err) { refused = /UTF-8/.test(String(err)) }
    check('non UTF-8 sources keep the original bytes and refuse lossy edits', refused &&
      bytes.equals(Buffer.from(await (await getFile(env, owner.jar, swap, 'old.bib')).arrayBuffer())))

    const sourceRoot = '/projects/' + swap
    const listing = await json<any>(env, owner.jar, 'GET', sourceRoot + '/sources?include=text')
    const batch = await json<any>(env, owner.jar, 'POST', sourceRoot + '/sources/batch', { paths: ['old.bib', 'main.tex'] })
    const skippedEdit = await json<any>(env, owner.jar, 'POST', sourceRoot + '/replace',
      { files: [{ path: 'old.bib', edits: [{ from: 0, to: 1, expected: 'c', insert: 'C' }] }] })
    check('source APIs skip invalid UTF-8 and replacement preserves bytes', [listing, batch].every(s =>
      s.skippedEncoding?.join() === 'old.bib' && !s.files.some((f: any) => f.path === 'old.bib') &&
      s.files.some((f: any) => f.path === 'main.tex' && f.content === makeArticle(1))) &&
      skippedEdit.replaced === 0 && skippedEdit.skipped.join() === 'old.bib' &&
      bytes.equals(Buffer.from(await (await getFile(env, owner.jar, swap, 'old.bib')).arrayBuffer())))

    {
      const pid = await createProject(env, owner.jar, 'Path transitions', { 'main.tex': 'unchanged', slot: 'flat' })
      const root = '/projects/' + pid
      const head = async () => (await historyVersions(env, owner.jar, pid)).versions[0]!.id
      const flat = await head()
      if (!(await api(env, owner.jar, 'DELETE', root + '/files/slot')).ok) throw Error('Delete slot failed')
      const child = 'slot/sub/chapter.tex'
      await putFile(env, owner.jar, pid, child, 'nested')
      const nested = await head()
      const action = (version: string, op: string) => json<any>(env, owner.jar, 'POST', root + '/history/' + version + '/' + op, {})
      const read = (path: string) => readSource(env, owner.jar, pid, path)
      const first = await action(nested, 'revert')
      const after = await read('slot')
      await action(first.versionId, 'revert')
      const undo = await read(child)
      await action(flat, 'restore')
      const restored = await read('slot')
      await action(nested, 'restore')
      check('history restore and revert exchange files and nested directories', after === 'flat' && undo === 'nested' &&
        restored === 'flat' && await read(child) === 'nested' && await read('main.tex') === 'unchanged')
    }

    const legacyVersion = (await historyVersions(env, owner.jar, swap)).versions[0]!.id
    await putFile(env, owner.jar, swap, 'old.bib', 'valid text')
    await putFile(env, owner.jar, swap, 'part', 'unchanged')
    const opened = await connectCollab(env, owner.cookie(), swap, oldId)
    try {
      const res = await api(env, owner.jar, 'POST', '/projects/' + swap + '/history/' + legacyVersion + '/restore',
        { json: { paths: ['part', 'old.bib'] } })
      check('live legacy restore refuses the entire batch before writing', res.status === 400 && (await res.text()).includes('UTF-8') &&
        opened.text.toString() === 'valid text' && await readSource(env, owner.jar, swap, 'old.bib') === 'valid text' &&
        await readSource(env, owner.jar, swap, 'part') === 'unchanged', { status: res.status })
    } finally { await opened.close() }

    for (const [kind, at] of [['left', 2], ['right', 1], ['both', 1]] as const) {
      const source = Buffer.from(legacyUpdates[kind], 'base64')
      const previous = new Y.Doc()
      Y.applyUpdate(previous, source)
      const original = previous.getText(TEXT_KEY).toString()
      const pid = await createProject(env, owner.jar, 'Nested legacy ' + kind, { 'main.tex': original })
      await addMember(env, owner, pid, reviewer, 'reviewer')
      const file = await resolveDoc(env, owner.jar, pid, 'main.tex')
      await pg.query('update project_docs set state=$1 where id=$2 and project_id=$3', [source, file, pid])
      const live = await connectCollab(env, reviewer.cookie(), pid, file)
      try {
        applyTrackedEdits(live.doc, [{ fromA: at, toA: at, insert: 'Q' }], reviewer.id, Date.now())
        await waitUnsynced(live.provider)
        await waitFor(async () => (await readDiskFile(env, pid, 'main.tex')).toString() === original.slice(0, at) + 'Q' + original.slice(at),
          'nested legacy edit persisted')
      } finally { await live.close() }
      const cold = new Y.Doc()
      Y.applyUpdate(cold, (await pg.query('select state from project_docs where id=$1', [file])).rows[0].state)
      const ids = resolveReview(cold).changes.filter(c => c.userId !== reviewer.id).map(c => c.id)
      const prefix = '/projects/' + pid + '/review/changes/'
      const decision = await json<any>(env, owner.jar, 'POST', prefix + 'reject', { docId: file, ids })
      await waitFor(async () => (await readDiskFile(env, pid, 'main.tex')).toString() === 'Qa', 'nested decision')
      const undone = await json<any>(env, owner.jar, 'POST', prefix + 'undo', { undoId: decision.undoId })
      check('cross-author legacy split and undo ' + kind, baseText(cold) === 'a' && ids.length === 2 && decision.count === 2 && undone.count === 2)
      cold.destroy()
      previous.destroy()
    }

    // Simulate an unopened pre-upgrade document. Seed only this fixture's
    // newly resolved row, before any client has established a live identity.
    for (const kind of ['left', 'interleaved'] as const) {
      const legacy = new Y.Doc()
      Y.applyUpdate(legacy, Buffer.from(legacyUpdates[kind], 'base64'))
      const originalText = legacy.getText(TEXT_KEY).toString()
      for (const [key, rec] of changesMap(legacy)) changesMap(legacy).set(key, { ...rec, userId: reviewer.id })
      const bytes = Buffer.from(Y.encodeStateAsUpdate(legacy))
      const pid = await createProject(env, owner.jar, 'Old client ' + kind, { 'main.tex': originalText })
      await addMember(env, owner, pid, reviewer, 'reviewer')
      const file = await resolveDoc(env, owner.jar, pid, 'main.tex')
      const prefix = '/projects/' + pid + '/review'
      await pg.query('update project_docs set state=$1 where id=$2 and project_id=$3', [bytes, file, pid])
      const read = async () => (await json<any>(env, owner.jar, 'GET', prefix)).changes
      const visible = await read()
      const preserved = bytes.equals((await pg.query('select state from project_docs where id=$1', [file])).rows[0].state)
      const ids = resolveReview(legacy).changes.map(c => c.id)
      const withdraw = (change: string) => json<any>(env, reviewer.jar, 'POST', prefix + '/changes/reject', { docId: file, ids: [change] })
      if (ids[1] && (await withdraw(ids[1])).count !== 1) throw new Error('Independent withdrawal failed')
      const accepted = await json<any>(env, owner.jar, 'POST', prefix + '/changes/accept', { docId: file, ids: [ids[0]] })
      const restored = await json<any>(env, owner.jar, 'POST', prefix + '/changes/undo', { undoId: accepted.undoId })
      const withdrawn = await withdraw(ids[0]!)
      await waitFor(async () => (await readDiskFile(env, pid, 'main.tex')).toString() === 'a', 'withdrawal persisted')
      const stored = new Y.Doc()
      Y.applyUpdate(stored, (await pg.query('select state from project_docs where id=$1', [file])).rows[0].state)
      check('legacy ' + kind + ' independent withdrawal, acceptance and undo',
        preserved && visible.length === ids.length && accepted.count === 1 && restored.count === 1 && withdrawn.count === 1 &&
        !(await read()).length && baseText(stored) === 'a' && stored.getText(TEXT_KEY).toString() === 'a' && !changesMap(stored).size)
      legacy.destroy()
      stored.destroy()
    }
    for (const kind of ['mixed', 'broken', 'zero', 'rewritten', 'cross', 'reverse', 'unrelated'] as const) {
      const collapsed = ['cross', 'reverse', 'unrelated'].includes(kind)
      const expected = collapsed ? 'a' : kind === 'rewritten' ? 'YQZWa' : 'YQZa'
      const id = await createProject(env, owner.jar, 'Legacy ' + kind, { 'main.tex': expected })
      await addMember(env, owner, id, reviewer, 'reviewer')
      const file = await resolveDoc(env, owner.jar, id, 'main.tex')
      const d = new Y.Doc()
      const text = d.getText(TEXT_KEY)
      text.insert(0, 'YZa')
      changesMap(d).set('old', { type: 'insert', userId: reviewer.id, ts: 1,
        start: kind === 'broken' ? { item: { client: 0, clock: 999 } } : relPos(text, 0, 0),
        end: kind === 'zero' ? relPos(text, 0, 0) : relPos(text, 2, -1) })
      const peer = new Y.Doc()
      if (collapsed) {
        text.delete(0, 2)
        text.insert(0, 'X')
        if (kind === 'cross') {
          Y.applyUpdate(peer, Y.encodeStateAsUpdate(d))
          peer.getText(TEXT_KEY).insert(1, 'Y')
          Y.applyUpdate(d, Y.encodeStateAsUpdate(peer))
        } else {
          if (kind === 'unrelated') d.getMap('other').set('separator', 1)
          text.insert(1, 'Y')
        }
        changesMap(d).set('old', { type: 'insert', userId: reviewer.id, ts: 2,
          start: relPos(text, kind === 'reverse' ? 1 : 0, 0), end: relPos(text, kind === 'reverse' ? 1 : 2, -1) })
        text.delete(0, 2)
      } else if (kind === 'rewritten') {
        text.insert(1, 'Q')
        text.insert(3, 'W')
        changesMap(d).set('old', { type: 'insert', userId: reviewer.id, ts: 2,
          start: relPos(text, 0, 0), end: relPos(text, 4, -1) })
      } else {
        Y.applyUpdate(peer, Y.encodeStateAsUpdate(d))
        peer.getText(TEXT_KEY).insert(1, 'Q')
        Y.applyUpdate(d, Y.encodeStateAsUpdate(peer))
      }
      const original = Buffer.from(Y.encodeStateAsUpdate(d))
      d.destroy()
      peer.destroy()
      const seeded = await pg.query('update project_docs set state=$1 where id=$2 and project_id=$3', [original, file, id])
      if (seeded.rowCount !== 1) throw new Error('Missing legacy fixture')
      const prefix = '/projects/' + id + '/review'
      const unchanged = async () => original.equals((await pg.query('select state from project_docs where id=$1', [file])).rows[0].state)
      await json(env, owner.jar, 'GET', prefix)
      const preserved = await unchanged()
      const decide = async (op: string, jar: typeof owner.jar) => {
        const res = await api(env, jar, 'POST', prefix + '/changes/' + op, { json: { docId: file, ids: ['old'] } })
        await res.arrayBuffer()
        return res.status
      }
      const reject = await decide('reject', reviewer.jar)
      const accept = await decide('accept', owner.jar)
      check('legacy ' + kind + ' proposal remains intact on read and conflicting decisions',
        preserved && reject === 409 && accept === 409 && await unchanged() &&
        await readSource(env, owner.jar, id, 'main.tex') === expected && (await readDiskFile(env, id, 'main.tex')).toString() === expected,
        { preserved, reject, accept })
      if (kind === 'mixed') {
        const role = async (value: string) => {
          const res = await api(env, owner.jar, 'PATCH', '/projects/' + id + '/members/' + reviewer.id, { json: { role: value } })
          await res.arrayBuffer()
          if (res.status !== 204) throw new Error('Failed to change test role')
        }
        await role('editor')
        const live = await connectCollab(env, reviewer.cookie(), id, file)
        try {
          applyTrackedEdits(live.doc, [{ fromA: 3, toA: 3, insert: 'W' }], reviewer.id, 3)
          await waitFor(async () => !live.provider.unsyncedChanges && (await readDiskFile(env, id, 'main.tex')).toString() === 'YQZWa',
            'legacy extension persisted')
        } finally { await live.close() }
        await role('reviewer')
        const status = await decide('reject', reviewer.jar)
        const state = new Y.Doc()
        Y.applyUpdate(state, (await pg.query('select state from project_docs where id=$1', [file])).rows[0].state)
        check('editing before demotion cannot turn ordinary text into a withdrawable legacy proposal',
          status === 409 && changesMap(state).size === 2 && changesMap(state).get('old')?.userId === reviewer.id &&
          state.getText(TEXT_KEY).toString() === 'YQZWa' && await readSource(env, owner.jar, id, 'main.tex') === 'YQZWa' &&
          (await readDiskFile(env, id, 'main.tex')).toString() === 'YQZWa', { status })
        const other = [...changesMap(state).keys()].find(key => key !== 'old')
        if (!other) throw Error('Missing independent proposal')
        const separate = await json<any>(env, reviewer.jar, 'POST', prefix + '/changes/reject', { docId: file, ids: [other] })
        await waitFor(async () => (await readDiskFile(env, id, 'main.tex')).toString() === 'YQZa', 'independent withdrawal')
        const after = new Y.Doc()
        Y.applyUpdate(after, (await pg.query('select state from project_docs where id=$1', [file])).rows[0].state)
        check('independent withdrawal keeps the entire ambiguous legacy range',
          separate.count === 1 && changesMap(after).size === 1 && changesMap(after).has('old') &&
          after.getText(TEXT_KEY).toString() === 'YQZa' && await decide('reject', reviewer.jar) === 409)
        after.destroy()
        state.destroy()
      }
    }
    // Reject a merged insertion that straddles a hidden deletion. A matching
    // visible proposal after undo alone does not establish the original order.
    for (const all of [true, false]) {
      const id = await createProject(env, owner.jar, 'Decision order ' + all, { 'main.tex': 'a' })
      await addMember(env, owner, id, reviewer, 'reviewer')
      const file = await resolveDoc(env, owner.jar, id, 'main.tex')
      const peer = await connectCollab(env, reviewer.cookie(), id, file)
      try {
        const decide = (action: string, body: object) =>
          json<any>(env, owner.jar, 'POST', `/projects/${id}/review/changes/${action}`, body)
        for (const [fromA, toA, insert] of [[0, 0, 'Y'], [1, 2, 'Z']] as const) {
          applyTrackedEdits(peer.doc, [{ fromA, toA, insert }], reviewer.id, Date.now())
          await waitUnsynced(peer.provider)
        }
        const before = resolveReview(peer.doc).changes
        const insertion = before.find(c => c.type === 'insert')!
        const deletion = before.find(c => c.type === 'delete')!
        const rejected = await decide('reject', all ? { docId: file } : { docId: file, ids: [insertion.id] })
        const undone = await decide('undo', { undoId: rejected.undoId })
        await waitFor(() => peer.text.toString() === 'YZ' && changesMap(peer.doc).has(insertion.id), 'proposal returns')
        const offset = resolveReview(peer.doc).changes.find(c => c.id === deletion.id)?.from
        const last = await decide('reject', { docId: file, ids: [deletion.id] })
        await waitFor(async () => peer.text.toString() === 'YaZ' && await storedDocText(pg, file) === 'YaZ' &&
          (await readDiskFile(env, id, 'main.tex')).toString() === 'YaZ', 'undo order on peer, disk and DB')
        const fromApi = await readSource(env, owner.jar, id, 'main.tex')
        check(all ? 'bulk rejection undo preserves hidden deletion order' : 'single rejection undo preserves hidden deletion order',
          deletion.from === 1 && offset === 1 && rejected.count === (all ? 2 : 1) && undone.count === rejected.count &&
          last.count === 1 && fromApi === 'YaZ', { offset, restored: undone.count })
      } finally { await peer.close() }
    }


    // Each side starts with the same Yjs characters, then deletes offline.
    for (const [value, left, right, role] of [
      ['a', 1, 0, 'editor'], ['abcd', 2, 1, 'editor'], ['aa', 1, 1, 'editor'],
      ['a', 1, 0, 'reviewer'], ['abcd', 2, 1, 'reviewer'], ['aa', 1, 1, 'reviewer'],
    ] as const) {
      const actor = role === 'editor' ? editor : reviewer
      const author = role === 'reviewer' && right ? editor : owner
      const extend = role === 'reviewer' && right > 0
      const id = await createProject(env, owner.jar, 'Overlapping edits ' + value, { 'main.tex': extend ? 'a' : value })
      await addMember(env, owner, id, actor, role)
      if (author !== owner) await addMember(env, owner, id, author, 'reviewer')
      const file = await resolveDoc(env, owner.jar, id, 'main.tex')
      const live = await connectCollab(env, author.cookie(), id, file)
      const stale = new Y.Doc()
      const offline = await connectCollabExistingDoc(env, actor.cookie(), id, file, stale)
      if (extend) {
        // The overlapping characters can arrive after the first handshake.
        await putFile(env, owner.jar, id, 'main.tex', value)
        await waitFor(() => stale.getText(TEXT_KEY).toString() === value && live.text.toString() === value, 'new characters')
      }
      await waitUnsynced(offline.provider)
      const socket = offline.provider.configuration.websocketProvider.webSocket
      if (!socket) throw Error('Missing offline transport')
      offline.provider.destroy()
      await waitFor(() => socket.readyState === WebSocket.CLOSED, 'offline transport closed')
      applyTrackedEdits(live.doc, [{ fromA: 0, toA: left, insert: '' }], author.id, 1)
      await waitUnsynced(live.provider)
      applyTrackedEdits(stale, [{ fromA: right, toA: right + left, insert: '' }], actor.id, 2)
      const peer = await connectCollabExistingDoc(env, actor.cookie(), id, file, stale)
      try {
        await waitFor(() => changesMap(live.doc).size === 2, 'both deletion records reach the online peer')
        const before = baseText(live.doc)
        if (role === 'reviewer') {
          const action = '/projects/' + id + '/review/changes/'
          const ids = [...changesMap(live.doc)].filter(([, rec]) => rec.userId === actor.id).map(([key]) => key)
          if (ids.length !== 1) throw Error('Expected an independent reviewer deletion')
          for (const user of [actor.id, author.id]) {
            const selected = [...changesMap(live.doc)].filter(([, rec]) => rec.userId === user).map(([key]) => key)
            const one = await json<any>(env, owner.jar, 'POST', action + 'reject', { docId: file, ids: selected })
            const remaining = user === actor.id ? value.slice(left) : value.slice(0, right) + value.slice(right + left)
            await waitFor(() => live.text.toString() === remaining && changesMap(live.doc).size === 1, 'independent rejection')
            await json(env, owner.jar, 'POST', action + 'undo', { undoId: one.undoId })
            await waitFor(() => changesMap(live.doc).size === 2 && live.text.toString() === value.slice(right + left), 'undo restores overlap')
          }
        }
        const result = await json<any>(env, owner.jar, 'POST', '/projects/' + id + '/review/changes/reject', { docId: file })
        await waitFor(async () => live.text.toString() === value && peer.text.toString() === value &&
          await storedDocText(pg, file) === value && (await readDiskFile(env, id, 'main.tex')).toString() === value,
          'original characters restored once')
        const reopened = await connectCollab(env, owner.cookie(), id, file)
        try {
          check((role === 'reviewer' ? 'offline reviewer overlap and undo: ' : 'offline deletions restore original identities once: ') + value,
            before === value && result.count === 2 && !changesMap(reopened.doc).size &&
            reopened.text.toString() === value && await readSource(env, owner.jar, id, 'main.tex') === value, { before, count: result.count })
        } finally { await reopened.close() }
      } finally { await peer.close(); await live.close() }
    }

    {
      const id = await createProject(env, owner.jar, 'Conflicting undo', { 'main.tex': 'a', 'other.tex': 'b' })
      await addMember(env, owner, id, editor, 'editor')
      const file = await resolveDoc(env, owner.jar, id, 'main.tex')
      const other = await resolveDoc(env, owner.jar, id, 'other.tex')
      const a = await connectCollab(env, owner.cookie(), id, file)
      const b = await connectCollab(env, editor.cookie(), id, file)
      const c = await connectCollab(env, owner.cookie(), id, other)
      const action = '/projects/' + id + '/review/changes/'
      const decide = (op: string, body: object) => json<any>(env, owner.jar, 'POST', action + op, body)
      try {
        applyTrackedEdits(a.doc, [{ fromA: 0, toA: 0, insert: 'Y' }], owner.id, 1)
        applyTrackedEdits(a.doc, [{ fromA: 1, toA: 2, insert: 'Z' }], owner.id, 2)
        applyTrackedEdits(c.doc, [{ fromA: 0, toA: 0, insert: 'X' }], owner.id, 3)
        await Promise.all([waitUnsynced(a.provider), waitUnsynced(c.provider)])
        const decision = await decide('reject', {})
        await waitFor(() => b.text.toString() === 'a' && !changesMap(b.doc).size && c.text.toString() === 'b', 'bulk decision')
        applyTrackedEdits(b.doc, [{ fromA: 0, toA: 0, insert: 'Q' }], editor.id, 4)
        await waitFor(() => a.text.toString() === 'Qa', 'intervening proposal')
        const undo = { undoId: decision.undoId }
        const conflict = await api(env, owner.jar, 'POST', action + 'undo', { json: undo })
        await waitFor(async () => await storedDocText(pg, file) === 'Qa' && await storedDocText(pg, other) === 'b', 'unchanged after conflict')
        const untouched = a.text.toString() === 'Qa' && b.text.toString() === 'Qa' && c.text.toString() === 'b' &&
          (await readDiskFile(env, id, 'main.tex')).toString() === 'Qa' && (await readDiskFile(env, id, 'other.tex')).toString() === 'b'
        await decide('reject', { docId: file })
        const retry = await decide('undo', undo)
        await waitFor(() => a.text.toString() === 'YZ' && b.text.toString() === 'YZ' && c.text.toString() === 'Xb', 'whole undo retry')
        check('cross-file undo is atomic on conflict and retryable', decision.count === 3 && conflict.status === 409 &&
          untouched && retry.count === 3 && await storedDocText(pg, file) === 'YZ' && await storedDocText(pg, other) === 'Xb',
          { status: conflict.status, untouched, restored: retry.count })
        const [ins, del] = resolveReview(a.doc).changes
        const first = await decide('reject', { docId: file, ids: [ins!.id] })
        const second = await decide('reject', { docId: file, ids: [del!.id] })
        const blocked = await api(env, owner.jar, 'POST', action + 'undo', { json: { undoId: first.undoId } })
        const intact = await storedDocText(pg, file) === 'a'
        await decide('undo', { undoId: second.undoId })
        await decide('undo', { undoId: first.undoId })
        await waitFor(() => a.text.toString() === 'YZ' && b.text.toString() === 'YZ', 'dependent undos')
        check('dependent decisions can be undone in reverse order after conflict', blocked.status === 409 && intact &&
          await storedDocText(pg, file) === 'YZ' && baseText(a.doc) === 'a' && changesMap(b.doc).size === 2,
          { status: blocked.status, intact })
      } finally { await a.close(); await b.close(); await c.close() }
    }

    // History: multiple snapshots during edits, restore old/latest/selected file, binary, git fsck.
    const histProject = await createProject(env, owner.jar, 'Reliability history', { 'main.tex': 'VERSION_ONE\n', 'notes.tex': 'NOTE_ONE\n', 'blob.bin': Buffer.from([1, 2, 3, 4, 5]) })
    const versions: Array<{ id: string; kind: string; message: string }> = []
    for (let i = 1; i <= 6; i++) {
      await putFile(env, owner.jar, histProject, 'main.tex', `VERSION_${i}\n` + 'line\n'.repeat(i * 10))
      if (i === 3) await putFile(env, owner.jar, histProject, 'notes.tex', 'NOTE_THREE\n')
      if (i === 4) await putFile(env, owner.jar, histProject, 'blob.bin', Buffer.from([9, 8, 7, 6, 5, 4, 3, 2, 1]))
      const committed = await commitHistory(env, owner.jar, histProject, `Validation version ${i}`)
      await sleep(1100)
      const v = await json<any>(env, owner.jar, 'GET', `/projects/${histProject}/history/${committed.versionId}`)
      versions.push({ id: committed.versionId, kind: v.kind, message: v.message })
    }
    const first = versions[0]!, latest = versions.at(-1)!
    // Restore old full version.
    const restoreOld = await json<any>(env, owner.jar, 'POST', `/projects/${histProject}/history/${first.id}/restore`, {})
    const afterOldMain = await readSource(env, owner.jar, histProject, 'main.tex')
    const afterOldBlob = await (await getFile(env, owner.jar, histProject, 'blob.bin')).arrayBuffer()
    const oldBlobOk = Buffer.from(afterOldBlob).equals(Buffer.from([1, 2, 3, 4, 5]))
    // Restore latest full version.
    const restoreLatest = await json<any>(env, owner.jar, 'POST', `/projects/${histProject}/history/${latest.id}/restore`, {})
    const afterLatestMain = await readSource(env, owner.jar, histProject, 'main.tex')
    const afterLatestBlob = Buffer.from(await (await getFile(env, owner.jar, histProject, 'blob.bin')).arrayBuffer())
    const latestBlobOk = afterLatestBlob.equals(Buffer.from([9, 8, 7, 6, 5, 4, 3, 2, 1]))
    // Restore just notes.tex from version 3.
    const v3 = versions[2]!
    const filesV3 = await json<any>(env, owner.jar, 'GET', `/projects/${histProject}/history/${v3.id}/files`)
    const restoreNotes = await json<any>(env, owner.jar, 'POST', `/projects/${histProject}/history/${v3.id}/restore`, { paths: ['notes.tex'] })
    const notesAfter = await readSource(env, owner.jar, histProject, 'notes.tex')
    const mainAfterPartial = await readSource(env, owner.jar, histProject, 'main.tex')
    // Post-restore operations: edit, save, compile, snapshot.
    await putFile(env, owner.jar, histProject, 'main.tex', makeArticle(1).replace('\\end{document}', '\\typeout{AFTER_RESTORE}\n\\end{document}'))
    const postCompile = await compile(env, owner.jar, histProject)
    const postCommit = await commitHistory(env, owner.jar, histProject, 'after restore')
    const repoDir = path.join(env.dataDir, 'data', 'history', `${histProject}.git`)
    const fsck = await execFileAsync('git', ['--git-dir', repoDir, 'fsck', '--full', '--no-progress']).then(r => ({ ok: true, out: r.stdout + r.stderr }), e => ({ ok: false, out: String(e.stderr ?? e.message) }))
    const countRes = await execFileAsync('git', ['--git-dir', repoDir, 'rev-list', '--count', 'HEAD']).then(r => Number(r.stdout.trim()), () => 0)
    report.sections.history = {
      versions: versions.length, restoreOld: { versionId: restoreOld.versionId, mainIsV1: afterOldMain.startsWith('VERSION_1\n'), blobOk: oldBlobOk },
      restoreLatest: { versionId: restoreLatest.versionId, mainIsV6: afterLatestMain.startsWith('VERSION_6\n'), blobOk: latestBlobOk },
      restorePartial: { versionId: restoreNotes.versionId, notesIsV3: notesAfter === 'NOTE_THREE\n', mainUnchanged: mainAfterPartial.startsWith('VERSION_6\n') },
      v3Files: filesV3.files?.map((f: any) => f.path),
      postRestoreEditSave: true, postCompile: { ok: postCompile.ok, status: postCompile.body?.status }, postCommit: { created: postCommit.created }, gitFsck: { ok: fsck.ok && !fsck.out.trim(), output: fsck.out.trim().slice(0, 400) }, gitCommitCount: countRes,
    }
    check('history restore old/latest/selected file, binary, git fsck and post-restore operations', afterOldMain.startsWith('VERSION_1\n') && oldBlobOk && afterLatestMain.startsWith('VERSION_6\n') && latestBlobOk && notesAfter === 'NOTE_THREE\n' && mainAfterPartial.startsWith('VERSION_6\n') && postCompile.ok && postCommit.created && fsck.ok && !fsck.out.trim(), report.sections.history)
  } catch (err) {
    report.errors.push(String((err as Error).stack ?? err))
    console.error('UNEXPECTED ERROR', err)
  } finally {
    await pg.end().catch(() => {})
    report.finishedAt = new Date().toISOString()
    report.ok = report.errors.length === 0 && report.checks.every((c: any) => c.ok)
    await fs.mkdir(path.dirname(outFile), { recursive: true })
    await fs.writeFile(outFile, JSON.stringify(report, null, 2))
    console.log(JSON.stringify({ ok: report.ok, outFile, checks: report.checks.length, failed: report.checks.filter((c: any) => !c.ok).map((c: any) => c.name), errors: report.errors.length }))
    setTimeout(() => process.exit(report.ok ? 0 : 1), 50).unref()
    process.exit(report.ok ? 0 : 1)
  }
}

async function connectCollabExistingDoc(env: ReturnType<typeof valEnv>, cookie: string, projectId: string, docId: string, doc: Y.Doc) {
  const { HocuspocusProvider } = await import('@hocuspocus/provider')
  const provider = new HocuspocusProvider({
    url: env.base.replace(/^http/, 'ws') + '/api/collab',
    name: `${projectId}/${docId}`,
    document: doc,
    token: cookie,
  })
  await waitFor(() => provider.isSynced, 'existing doc resync', { timeoutMs: 15_000, intervalMs: 25 })
  return {
    doc, provider, text: doc.getText(TEXT_KEY),
    close: async () => { provider.destroy(); doc.destroy() },
  }
}

await main()
