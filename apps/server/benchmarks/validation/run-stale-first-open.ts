// Both clients must share the first-open identity across an offline period and an unload.
import fs from 'node:fs/promises'
import path from 'node:path'
import * as Y from 'yjs'
import { HocuspocusProvider } from '@hocuspocus/provider'
import { TEXT_KEY } from '@coltex/review'
import { addMember, connectCollab, createProject, inviteUser, json, openPg, storedDocText, parseFlags, readSource, resolveDoc, setupAdmin, sleep, valEnv, waitFor, waitHealthy } from './lib.ts'

const { flags } = parseFlags()
const env = valEnv()
const outFile = flags.out ?? '/tmp/coltex-validation-stale-duplication.json'
const report: any = { startedAt: new Date().toISOString(), base: env.base }
const article = '\\documentclass{article}\n\\begin{document}\n' + 'Unique paragraph line with 中文 and math $x^2$.\n'.repeat(200) + '\\end{document}\n'

async function providerFor(cookie: string, projectId: string, docId: string, doc: Y.Doc) {
  const provider = new HocuspocusProvider({
    url: env.base.replace(/^http/, 'ws') + '/api/collab',
    name: `${projectId}/${docId}`,
    document: doc,
    token: cookie,
  })
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('sync timeout')), 15_000)
    provider.on('synced', () => { clearTimeout(timer); resolve() })
    provider.on('authenticationFailed', ({ reason }: { reason: string }) => { clearTimeout(timer); reject(new Error(`auth failed: ${reason}`)) })
  })
  await waitFor(() => (provider as any).unsyncedChanges === 0, 'ack', { timeoutMs: 10_000, intervalMs: 5 })
  return provider
}

async function main() {
  await waitHealthy(env)
  const admin = await setupAdmin(env)
  const runId = Date.now()
  const owner = await inviteUser(env, admin, `dup-owner+${runId}@validation.test`, 'Correct-horse-2', { name: 'Dup Owner' })
  const editor = await inviteUser(env, admin, `dup-editor+${runId}@validation.test`, 'Correct-horse-3', { name: 'Dup Editor' })
  const projectId = await createProject(env, owner.jar, 'StaleDuplication ' + runId, { 'main.tex': article })
  await addMember(env, owner, projectId, editor, 'editor')
  const docId = await resolveDoc(env, owner.jar, projectId, 'main.tex')
  const pg = await openPg(env)
  const stateBefore = await pg.query('select state is null as isnull from project_docs where id = $1', [docId])
  // A opens the file for the first time. No edit occurs.
  const docA = new Y.Doc()
  const providerA = await providerFor(owner.cookie(), projectId, docId, docA)
  const aInitialText = docA.getText(TEXT_KEY).toString()
  providerA.destroy() // A goes offline while holding the browser's Y.Doc in memory
  await sleep(4000) // server document unloads
  const stateAfterUnload = await pg.query('select state is null as isnull from project_docs where id = $1', [docId])
  // B opens the same file and edits it. B must reuse A’s history.
  const clientB = await connectCollab(env, editor.cookie(), projectId, docId)
  const markerB = `ONLINE_B_${runId}`
  clientB.doc.transact(() => clientB.text.insert(0, `% ${markerB}\n`))
  await waitFor(() => (clientB.provider as any).unsyncedChanges === 0, 'B ack', { timeoutMs: 10_000, intervalMs: 5 })
  await waitFor(async () => (await readSource(env, owner.jar, projectId, 'main.tex')).includes(markerB), 'B persisted', { timeoutMs: 15_000, intervalMs: 50 })
  const diskBeforeA = await readSource(env, owner.jar, projectId, 'main.tex')
  // A reconnects with its stale, unmodified Y.Doc.
  const providerA2 = await providerFor(owner.cookie(), projectId, docId, docA)
  await sleep(500)
  const aText = docA.getText(TEXT_KEY).toString()
  const bText = clientB.text.toString()
  await sleep(2500)
  const diskAfterA = await readSource(env, owner.jar, projectId, 'main.tex')
  const countDocClass = (s: string) => s.split('\\documentclass').length - 1
  const countMarker = (s: string, m: string) => s.split(m).length - 1
  const expectedText = '% ' + markerB + '\n' + aInitialText
  const dbText = await storedDocText(pg, docId)
  report.ok = stateBefore.rows[0]?.isnull === true && stateAfterUnload.rows[0]?.isnull === false &&
    [diskBeforeA, diskAfterA, dbText, aText, bText].every(text => text === expectedText)
  report.result = {
    exactMatch: report.ok,
    projectId, docId, initialChars: aInitialText.length, initialDocumentClassCount: countDocClass(aInitialText),
    dbStateIsNullBeforeOpen: stateBefore.rows[0]?.isnull, dbStateIsNullAfterUnload: stateAfterUnload.rows[0]?.isnull,
    diskBeforeAChars: diskBeforeA.length, diskBeforeAMarkerCount: countMarker(diskBeforeA, markerB),
    afterAReconnect: {
      aDocChars: aText.length, aDocDocumentClassCount: countDocClass(aText),
      bDocChars: bText.length, bDocDocumentClassCount: countDocClass(bText),
      diskChars: diskAfterA.length, diskDocumentClassCount: countDocClass(diskAfterA),
      markerBCountOnDisk: countMarker(diskAfterA, markerB),
      duplicated: countDocClass(aText) > 1 || countDocClass(diskAfterA) > 1,
    },
    expected: 'same text and a single marker in both clients, storage and database',
  }
  await providerA2.destroy(); docA.destroy()
  await clientB.close()
  await pg.end()
  report.finishedAt = new Date().toISOString()
  await fs.writeFile(outFile, JSON.stringify(report, null, 2))
  console.log(JSON.stringify({ outFile, result: report.result }))
  process.exit(report.ok ? 0 : 2)
}

await main()
