// Defensive security and permission-contract validation against the
// disposable validation stack. Uses only normal product interfaces and test
// accounts/synthetic data; no attack tooling or exploit attempts.
import fs from 'node:fs/promises'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import * as Y from 'yjs'
import { applyTrackedEdits, changesMap, commentsMap, relPos, TEXT_KEY } from '@coltex/review'
import yazl from 'yazl'
import {
  addMember, api, compile, connectCollab, containerName, createProject, createCommentFromDoc, docker,
  getFile, inviteUser, jarCookie, json, newJar, parseFlags, putFile, readSource, resolveDoc,
  setupAdmin, signIn, sleep, valEnv, waitFor, waitHealthy,
} from './lib.ts'

const execFileAsync = promisify(execFile)
const { flags } = parseFlags()
const env = valEnv()
const server = containerName(env, 'server')
const compiler = containerName(env, 'compiler')
const postgres = containerName(env, 'postgres')
const valkey = containerName(env, 'valkey')
const outFile = flags.out ?? '/tmp/coltex-validation-security.json'
const report: any = { base: env.base, project: env.project, startedAt: new Date().toISOString(), checks: [], sections: {}, errors: [] }
const check = (name: string, ok: boolean, detail: any = {}) => {
  report.checks.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${JSON.stringify(detail).slice(0, 1200)}`)
}
async function statusOf(jar: any, method: string, pathname: string, payload?: unknown, headers?: Record<string, string>) {
  const res = await api(env, jar?.jar ?? jar, method, pathname, payload === undefined ? { headers } : { json: payload, headers })
  const text = await res.text()
  return { status: res.status, text: text.slice(0, 300) }
}

async function rawSignIn(env: ReturnType<typeof valEnv>, email: string, password: string, origin = env.base) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch(env.base + '/api/auth/sign-in/email', {
      method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify({ email, password }),
    })
    if (res.status !== 429 || attempt === 4) return res
    await res.body?.cancel()
    await sleep(10_500)
  }
  throw new Error('unreachable')
}

async function main() {
  const admin = await setupAdmin(env)
  const runId = Date.now()
  const owner = await inviteUser(env, admin, `owner+s${runId}@validation.test`, 'Correct-horse-2', { name: 'Owner' })
  const editor = await inviteUser(env, admin, `editor+s${runId}@validation.test`, 'Correct-horse-3', { name: 'Editor' })
  const reviewer = await inviteUser(env, admin, `reviewer+s${runId}@validation.test`, 'Correct-horse-4', { name: 'Reviewer' })
  const viewer = await inviteUser(env, admin, `viewer+s${runId}@validation.test`, 'Correct-horse-5', { name: 'Viewer' })
  const nonmember = await inviteUser(env, admin, `nonmember+s${runId}@validation.test`, 'Correct-horse-6', { name: 'Nonmember' })
  const removed = await inviteUser(env, admin, `removed+s${runId}@validation.test`, 'Correct-horse-7', { name: 'Removed' })
  const liveRemoved = await inviteUser(env, admin, `live-removed+s${runId}@validation.test`, 'Correct-horse-8', { name: 'LiveRemoved' })
  const otherOwner = await inviteUser(env, admin, `other+s${runId}@validation.test`, 'Correct-horse-9', { name: 'OtherOwner' })

  const article = '\\documentclass{article}\n\\begin{document}\nSecurity matrix content.\n\\end{document}\n'
  const projectId = await createProject(env, owner.jar, 'SecurityMatrix ' + runId, { 'main.tex': article, 'secret.txt': 'MATRIX_SECRET' })
  await addMember(env, owner, projectId, editor, 'editor')
  await addMember(env, owner, projectId, reviewer, 'reviewer')
  await addMember(env, owner, projectId, viewer, 'viewer')
  await addMember(env, owner, projectId, removed, 'viewer')
  await addMember(env, owner, projectId, liveRemoved, 'viewer')
  // Remove `removed` before the matrix.
  const removedMember = (await json<any[]>(env, owner.jar, 'GET', `/projects/${projectId}/members`)).find(m => m.email === removed.email)
  const delRemoved = await api(env, owner.jar, 'DELETE', `/projects/${projectId}/members/${removedMember?.userId}`)
  await api(env, owner.jar, 'PATCH', `/projects/${projectId}`, { json: { autoRoot: true } })
  const docId = await resolveDoc(env, owner.jar, projectId, 'main.tex')
  const ownerDoc = await connectCollab(env, owner.cookie(), projectId, docId)
  await waitFor(() => (ownerDoc.provider as any).unsyncedChanges === 0, 'security owner doc ack', { timeoutMs: 10_000, intervalMs: 5 })
  const relStart = relPos(ownerDoc.text, 0, 0)
  const relEnd = relPos(ownerDoc.text, 10, -1)
  const visitorRoles: Array<[string, any | undefined, string]> = [
    ['owner', owner, 'owner'], ['editor', editor, 'editor'], ['reviewer', reviewer, 'reviewer'], ['viewer', viewer, 'viewer'],
    ['nonmember', nonmember, 'nonmember'], ['removed', removed, 'removed'], ['adminNonMember', admin, 'nonmember'], ['anonymous', undefined, 'anonymous'],
  ]
  const matrix: Record<string, Record<string, any>> = {}
  const checkStatus = async (op: string, jar: any, method: string, pathname: string, payload: unknown, expected: Record<string, number[]>, opts: { headers?: Record<string, string> } = {}) => {
    matrix[op] ??= {}
    for (const [label, act, kind] of visitorRoles) {
      const res = await statusOf(act, method, pathname, payload, opts.headers)
      matrix[op][label] = res.status
      const want = expected[kind] ?? []
      if (!want.includes(res.status)) {
        report.errors.push(`${op} ${label}: expected ${want.join('/')} got ${res.status} ${res.text.slice(0, 120)}`)
      }
    }
  }
  // 1) Read/project access
  await checkStatus('viewProject', undefined, 'GET', `/projects/${projectId}`, undefined, { owner: [200], editor: [200], reviewer: [200], viewer: [200], nonmember: [404], removed: [404], anonymous: [401] })
  await checkStatus('viewFile', undefined, 'GET', `/projects/${projectId}/files/secret.txt`, undefined, { owner: [200], editor: [200], reviewer: [200], viewer: [200], nonmember: [404], removed: [404], anonymous: [401] })
  // 2) Write/delete
  for (const [label, act] of visitorRoles) {
    const res = await statusOf(act, 'PUT', `/projects/${projectId}/files/matrix-${label}.tex`, 'written by ' + label, { 'content-type': 'text/plain' })
    matrix.writeFile ??= {}; matrix.writeFile[label] = res.status
  }
  // delete unique file created by owner for each action is expensive; use one temp file + unauthorized attempts first then owner delete
  for (const [label, act] of visitorRoles) {
    const temp = `to-delete-${label}.tex`
    await putFile(env, owner.jar, projectId, temp, 'delete me')
    const res = await statusOf(act, 'DELETE', `/projects/${projectId}/files/${temp}`)
    matrix.deleteFile ??= {}; matrix.deleteFile[label] = res.status
  }
  // 3) Download/compile/build view
  await checkStatus('downloadZip', undefined, 'GET', `/projects/${projectId}/download.zip`, undefined, { owner: [200], editor: [200], reviewer: [200], viewer: [200], nonmember: [404], removed: [404], anonymous: [401] })
  const ownerCompile = await compile(env, owner.jar, projectId, {})
  const viewerCompile = await compile(env, viewer.jar, projectId, {})
  const nonmemberCompile = await compile(env, nonmember.jar, projectId, {})
  const anonCompile = await api(env, undefined, 'POST', `/projects/${projectId}/compile`, { json: {} })
  matrix.compile = { owner: ownerCompile.status, viewer: viewerCompile.status, nonmember: nonmemberCompile.status, anonymous: anonCompile.status }
  const buildId = ownerCompile.body?.buildId
  if (buildId) await checkStatus('viewBuildPdf', undefined, 'GET', `/projects/${projectId}/builds/${buildId}/output.pdf`, undefined, { owner: [200], editor: [200], reviewer: [200], viewer: [200], nonmember: [404], removed: [404], anonymous: [401] })
  // 4) Comments: all members including viewer may comment; nonmembers do not see project
  const commentPayload = { docId, start: relStart, end: relEnd, content: 'security matrix comment' }
  for (const [label, act] of visitorRoles) {
    const res = await statusOf(act, 'POST', `/projects/${projectId}/review/threads`, { ...commentPayload, content: `comment by ${label}` })
    matrix.commentCreate ??= {}; matrix.commentCreate[label] = res.status
  }
  const allThreads = await json<any>(env, owner.jar, 'GET', `/projects/${projectId}/review`)
  const ownerThread = allThreads.threads.find((t: any) => t.messages?.[0]?.content === 'comment by owner') ?? allThreads.threads[0]
  if (ownerThread) {
    for (const [label, act] of visitorRoles) {
      const res = await statusOf(act, 'POST', `/projects/${projectId}/review/threads/${ownerThread.id}/messages`, { content: `reply by ${label}` })
      matrix.commentReply ??= {}; matrix.commentReply[label] = res.status
    }
  }
  // 5) Track toggle + project settings
  for (const [label, act] of visitorRoles) {
    const r1 = await statusOf(act, 'PUT', `/projects/${projectId}/review/track-changes`, { everyone: false, users: [] })
    matrix.trackToggle ??= {}; matrix.trackToggle[label] = r1.status
    const r2 = await statusOf(act, 'PATCH', `/projects/${projectId}`, { autoRoot: true })
    matrix.projectSettings ??= {}; matrix.projectSettings[label] = r2.status
  }
  // 6) History
  await checkStatus('historyList', undefined, 'GET', `/projects/${projectId}/history?limit=20`, undefined, { owner: [200], editor: [200], reviewer: [200], viewer: [200], nonmember: [404], removed: [404], anonymous: [401] })
  for (const [label, act] of visitorRoles) {
    const r1 = await statusOf(act, 'POST', `/projects/${projectId}/history/commit`, { message: 'matrix commit by ' + label })
    matrix.historyCommit ??= {}; matrix.historyCommit[label] = r1.status
    const r2 = await statusOf(act, 'POST', `/projects/${projectId}/history/labels`, { name: 'matrix-label-' + label })
    matrix.historyLabel ??= {}; matrix.historyLabel[label] = r2.status
  }
  // 7) Members list / add / role / transfer
  await checkStatus('membersList', undefined, 'GET', `/projects/${projectId}/members`, undefined, { owner: [200], editor: [200], reviewer: [200], viewer: [200], nonmember: [404], removed: [404], anonymous: [401] })
  for (const [label, act] of visitorRoles) {
    if (label === 'owner') continue
    const r = await statusOf(act, 'POST', `/projects/${projectId}/members`, { email: otherOwner.email, role: 'viewer' })
    matrix.membersAdd ??= {}; matrix.membersAdd[label] = r.status
  }
  // Owner add + remove outsider, and ownership transfer protection on a temporary project.
  const addOut = await statusOf(owner, 'POST', `/projects/${projectId}/members`, { email: otherOwner.email, role: 'viewer' })
  matrix.membersAdd.owner = addOut.status
  const addedMember = (await json<any[]>(env, owner.jar, 'GET', `/projects/${projectId}/members`)).find(m => m.email === otherOwner.email)
  const removeOut = addedMember ? await statusOf(owner, 'DELETE', `/projects/${projectId}/members/${addedMember.userId}`) : { status: 0 }
  matrix.ownerAddRemoveMember = { add: addOut.status, remove: removeOut.status }
  const tempProject = await createProject(env, owner.jar, 'TransferSecurity ' + runId, { 'main.tex': article })
  await addMember(env, owner, tempProject, otherOwner, 'editor')
  await addMember(env, owner, tempProject, editor, 'editor')
  await addMember(env, owner, tempProject, viewer, 'viewer')
  const transferEditor = await statusOf(editor, 'POST', `/projects/${tempProject}/transfer`, { userId: otherOwner.id })
  const transferViewer = await statusOf(viewer, 'POST', `/projects/${tempProject}/transfer`, { userId: otherOwner.id })
  const transferOwner = await statusOf(owner, 'POST', `/projects/${tempProject}/transfer`, { userId: otherOwner.id })
  const transferred = await json<any>(env, otherOwner.jar, 'GET', `/projects/${tempProject}`)
  const oldOwnerRole = (await json<any[]>(env, otherOwner.jar, 'GET', `/projects/${tempProject}/members`)).find(m => m.email === owner.email)?.role
  matrix.ownershipTransfer = { editorAttempt: transferEditor.status, viewerAttempt: transferViewer.status, ownerAttempt: transferOwner.status, newOwnerRole: transferred.role, oldOwnerRole }
  // 8) Review decisions: create one suggestion each by reviewer and editor via WebSocket.
  const reviewerClient = await connectCollab(env, reviewer.cookie(), projectId, docId)
  await waitFor(() => (reviewerClient.provider as any).unsyncedChanges === 0, 'reviewer initial ack', { timeoutMs: 10_000, intervalMs: 5 })
  const editorClient = await connectCollab(env, editor.cookie(), projectId, docId)
  await waitFor(() => (editorClient.provider as any).unsyncedChanges === 0, 'editor initial ack', { timeoutMs: 10_000, intervalMs: 5 })
  const endAt = ownerDoc.text.length
  applyTrackedEdits(reviewerClient.doc, [{ fromA: endAt, toA: endAt, insert: 'REVIEWER_SUGGESTION_SECURITY' }], reviewer.id, Date.now())
  applyTrackedEdits(editorClient.doc, [{ fromA: endAt, toA: endAt, insert: 'EDITOR_SUGGESTION_SECURITY' }], editor.id, Date.now())
  await waitFor(() => (reviewerClient.provider as any).unsyncedChanges === 0, 'reviewer suggestion ack', { timeoutMs: 10_000, intervalMs: 5 })
  await waitFor(() => (editorClient.provider as any).unsyncedChanges === 0, 'editor suggestion ack', { timeoutMs: 10_000, intervalMs: 5 })
  await waitFor(() => ownerDoc.text.toString().includes('REVIEWER_SUGGESTION_SECURITY') && ownerDoc.text.toString().includes('EDITOR_SUGGESTION_SECURITY'), 'owner sees suggestions', { timeoutMs: 10_000, intervalMs: 20 })
  const stateWithChanges = await json<any>(env, owner.jar, 'GET', `/projects/${projectId}/review`)
  const revSug = stateWithChanges.changes.find((c: any) => c.text === 'REVIEWER_SUGGESTION_SECURITY')
  const edSug = stateWithChanges.changes.find((c: any) => c.text === 'EDITOR_SUGGESTION_SECURITY')
  matrix.reviewDecide = {}
  for (const [label, act] of visitorRoles) {
    if (label === 'owner' || label === 'editor') continue
    const res = await statusOf(act, 'POST', `/projects/${projectId}/review/changes/accept`, { ids: [revSug?.id ?? 'missing'] })
    matrix.reviewDecide[label] = res.status
  }
  const reviewerOther = await statusOf(reviewer, 'POST', `/projects/${projectId}/review/changes/accept`, { ids: [edSug?.id ?? 'missing'] })
  const viewerDecide = matrix.reviewDecide.viewer
  const ownerDecide = await statusOf(owner, 'POST', `/projects/${projectId}/review/changes/accept`, { ids: [revSug?.id ?? 'missing'] })
  matrix.reviewDecide.owner = ownerDecide.status
  const ownerUndo = ownerDecide.status === 200 && ownerDecide.text ? await statusOf(owner, 'POST', `/projects/${projectId}/review/changes/undo`, { undoId: JSON.parse(ownerDecide.text).undoId }) : null
  const editorReject = await statusOf(editor, 'POST', `/projects/${projectId}/review/changes/reject`, { ids: [edSug?.id ?? 'missing'] })
  matrix.reviewDecide.editor = editorReject.status
  matrix.reviewDecideDetail = { reviewerOtherEditorSuggestion: reviewerOther.status, viewerAccept: viewerDecide, ownerAccept: ownerDecide.status, ownerUndo: ownerUndo?.status, editorReject: editorReject.status }
  await reviewerClient.close(); await editorClient.close()
  // Exercise actual withdrawal, including the boundary where an old
  // accepted insertion would include another author's later contribution.
  for (const variant of ['plain', 'legacy', 'accepted']) {
    const accepted = variant === 'accepted'
    const id = await createProject(env, owner.jar, 'Withdrawal ' + variant, { 'main.tex': 'a' })
    await addMember(env, owner, id, reviewer, 'reviewer')
    const file = await resolveDoc(env, owner.jar, id, 'main.tex')
    const a = await connectCollab(env, owner.cookie(), id, file)
    const b = await connectCollab(env, reviewer.cookie(), id, file)
    const prefix = '/projects/' + id + '/review/changes/'
    const proposals = () => json<any>(env, owner.jar, 'GET', '/projects/' + id + '/review')
    try {
      if (variant === 'legacy') {
        // The v0.0.6 wire format. Arrive after both peers have opened the file.
        b.doc.transact(() => {
          b.text.insert(0, 'YZ')
          changesMap(b.doc).set('legacy', { type: 'insert', start: relPos(b.text, 0, 0),
            end: relPos(b.text, 2, -1), userId: reviewer.id, ts: 1 })
        })
      } else applyTrackedEdits(b.doc, [{ fromA: 0, toA: 0, insert: 'YZ' }], reviewer.id, 1)
      await waitFor(() => a.text.toString() === 'YZa', 'owner received proposal')
      const ids = [...changesMap(a.doc).keys()]
      if (accepted) {
        const { undoId } = await json<any>(env, owner.jar, 'POST', prefix + 'accept', { docId: file, ids })
        await waitFor(() => !changesMap(a.doc).size && !changesMap(b.doc).size, 'accept synced')
        applyTrackedEdits(a.doc, [{ fromA: 1, toA: 1, insert: 'Q' }], owner.id, 2)
        await waitFor(() => b.text.toString() === 'YQZa', 'nested owner proposal')
        const undo = await statusOf(owner, 'POST', prefix + 'undo', { undoId })
        const foreign = [...changesMap(b.doc).keys()]
        const denied = await statusOf(reviewer, 'POST', prefix + 'reject', { docId: file, ids: foreign })
        const stale = await statusOf(reviewer, 'POST', prefix + 'reject', { docId: file, ids })
        const current = (await proposals()).changes
        check('undo cannot transfer a nested owner proposal to a reviewer',
          undo.status === 409 && denied.status === 403 && stale.status === 200 && JSON.parse(stale.text).count === 0 &&
          current.length === 1 && current[0].text === 'Q' && current[0].userId === owner.id &&
          await readSource(env, owner.jar, id, 'main.tex') === 'YQZa', { conflict: undo.status, denied: denied.status })
      } else {
        a.text.insert(1, 'Q')
        await waitFor(() => b.text.toString() === 'YQZa' && changesMap(b.doc).size === 2, 'split around plain text')
        const own = (await proposals()).changes.filter((r: any) => r.userId === reviewer.id)
        const withdrawn = await json<any>(env, reviewer.jar, 'POST', prefix + 'reject', { docId: file, ids: own.map((r: any) => r.id) })
        await waitFor(() => a.text.toString() === 'Qa' && b.text.toString() === 'Qa', 'owner text survives withdrawal')
        check(variant + ' withdrawal preserves untracked owner content on both clients and on disk',
          withdrawn.count === 2 && !(await proposals()).changes.length &&
          (await fs.readFile(path.join(env.dataDir, 'data/projects', id, 'main.tex'), 'utf8')) === 'Qa',
          { count: withdrawn.count })
      }
    } finally { await a.close(); await b.close() }
  }
  {
    const id = await createProject(env, owner.jar, 'Membership lifecycle', { 'main.tex': 'a' })
    await addMember(env, owner, id, editor, 'editor')
    const file = await resolveDoc(env, owner.jar, id, 'main.tex')
    const a = await connectCollab(env, owner.cookie(), id, file)
    try {
      applyTrackedEdits(a.doc, [{ fromA: 0, toA: 0, insert: 'X' }], owner.id, 1)
      await waitFor(() => !a.provider.unsyncedChanges, 'membership proposal synced')
      const prefix = '/projects/' + id
      const { undoId } = await json<any>(env, editor.jar, 'POST', prefix + '/review/changes/reject', { docId: file })
      const remove = await statusOf(owner, 'DELETE', prefix + '/members/' + editor.id)
      const undo = () => statusOf(editor, 'POST', prefix + '/review/changes/undo', { undoId })
      const denied = await undo()
      await addMember(env, owner, id, editor, 'editor')
      const expired = await undo()
      check('rejoining as editor cannot revive an old undo', !!undoId && remove.status === 204 && denied.status === 404 &&
        expired.status === 404 && await readSource(env, owner.jar, id, 'main.tex') === 'a',
        { removed: denied.status, rejoined: expired.status })
    } finally { await a.close() }
  }
  // 9) Git bridge permissions for each role.
  const gitChecks: Record<string, any> = {}
  const tokens: Record<string, any> = {}
  for (const [label, act] of [['owner', owner], ['editor', editor], ['reviewer', reviewer], ['viewer', viewer], ['nonmember', nonmember]] as const) {
    const tokenRes = await api(env, act.jar, 'POST', '/me/git-tokens', { json: { name: 'sec-' + label, uses: ['git'], projectIds: [projectId] } })
    if (tokenRes.ok) tokens[label] = await tokenRes.json()
    else gitChecks[label + 'TokenCreate'] = tokenRes.status
  }
  const adminTokenTry = await statusOf(admin, 'POST', '/me/git-tokens', { name: 'admin-probe', uses: ['git'], projectIds: [projectId] })
  const readOnlyToken = await json<any>(env, owner.jar, 'POST', '/me/git-tokens', { name: 'read-only', uses: ['git'], projectIds: [projectId], readOnly: true })
  const gitUrl = (service: string) => `${env.base}/api/git/${projectId}.git/info/refs?service=git-${service}-pack`
  const basic = (user: string, token: string) => `Basic ${Buffer.from(`git:${token}`).toString('base64')}`
  for (const label of ['owner', 'editor', 'reviewer', 'viewer', 'nonmember']) {
    if (!tokens[label]) continue
    const read = await fetch(gitUrl('upload'), { headers: { authorization: basic('git', tokens[label].token) } })
    await read.body?.cancel()
    const write = await fetch(gitUrl('receive'), { headers: { authorization: basic('git', tokens[label].token) } })
    await write.body?.cancel()
    gitChecks[label] = { read: read.status, write: write.status }
  }
  const roRead = await fetch(gitUrl('upload'), { headers: { authorization: basic('git', readOnlyToken.token) } }); await roRead.body?.cancel()
  const roWrite = await fetch(gitUrl('receive'), { headers: { authorization: basic('git', readOnlyToken.token) } }); await roWrite.body?.cancel()
  const anonRead = await fetch(gitUrl('upload')); await anonRead.body?.cancel()
  gitChecks.readOnlyToken = { read: roRead.status, write: roWrite.status }
  gitChecks.anonymousRead = anonRead.status
  gitChecks.adminTokenCreate = adminTokenTry.status
  matrix.gitBridge = gitChecks
  // 10) AI session read boundary and MCP token auth/origin.
  const aiSessionStatuses: Record<string, number> = {}
  for (const [label, act] of visitorRoles) {
    const res = await statusOf(act, 'GET', `/projects/${projectId}/ai/session`)
    matrix.aiSessionRead ??= {}; matrix.aiSessionRead[label] = res.status
  }
  const aiAdminAdmin = await statusOf(admin, 'GET', '/admin/ai')
  const aiAdminOwner = await statusOf(owner, 'GET', '/admin/ai')
  const skillListOwner = await statusOf(owner, 'GET', '/me/ai/skills')
  const skillListAnon = await statusOf(undefined, 'GET', '/me/ai/skills')
  matrix.aiBoundary = { aiAdminAdmin: aiAdminAdmin.status, aiAdminOwner: aiAdminOwner.status, skillListOwner: skillListOwner.status, skillListAnon: skillListAnon.status, note: 'No AI provider is configured in the validation stack; session endpoints return 403 no-access/no-provider for members while non-members/anon are rejected first.' }
  const noMcp = await fetch(env.base + '/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json', origin: env.base }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) })
  await noMcp.body?.cancel()
  const mcpToken = await json<any>(env, owner.jar, 'POST', '/me/git-tokens', { name: 'mcp-sec', uses: ['mcp'], projectIds: [projectId] })
  const evilMcp = await fetch(env.base + '/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://evil.invalid', authorization: `Bearer ${mcpToken.token}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) })
  const evilBody = await evilMcp.text()
  const goodMcp = await fetch(env.base + '/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json', origin: env.base, authorization: `Bearer ${mcpToken.token}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) })
  const goodBody = await goodMcp.text()
  try { await goodMcp.body?.cancel() } catch { /* consumed */ }
  matrix.mcp = { noToken: noMcp.status, evilOrigin: evilMcp.status, evilBody: evilBody.slice(0, 120), goodStatus: goodMcp.status, goodTools: (() => { try { return JSON.parse(goodBody).result?.tools?.map((t: any) => t.name) } catch { return null } })() }
  // 11) WebSocket enforcement: viewer read-only, reviewer suggestion-only, live role downgrade/removal.
  const wsTokens: Record<string, any> = {}
  {
    const pid = await createProject(env, owner.jar, 'Duplicate deletion', { 'main.tex': 'abc' })
    await addMember(env, owner, pid, reviewer, 'reviewer')
    const file = await resolveDoc(env, owner.jar, pid, 'main.tex')
    const author = await connectCollab(env, owner.cookie(), pid, file)
    try {
      applyTrackedEdits(author.doc, [{ fromA: 1, toA: 2, insert: '' }], owner.id, 1)
      await waitFor(() => !author.provider.unsyncedChanges, 'owner deletion')
      // Transport acknowledgement precedes the debounced file save.
      await waitFor(async () => await readSource(env, owner.jar, pid, 'main.tex') === 'ac', 'owner deletion on disk')
      const [original] = changesMap(author.doc).keys()
      let reason = ''
      const newcomer = await connectCollab(env, reviewer.cookie(), pid, file, { onClose: r => { reason = r } })
      try {
        const rec = [...changesMap(newcomer.doc).values()][0]!
        changesMap(newcomer.doc).set('duplicate', { ...rec, userId: reviewer.id })
        await waitFor(() => reason.startsWith('coltex/suggestion-refused'), 'duplicate refused')
        const state = await json<any>(env, owner.jar, 'GET', '/projects/' + pid + '/review')
        const stored = await readSource(env, owner.jar, pid, 'main.tex')
        check('a copied deletion cannot take ownership after sync', changesMap(author.doc).size === 1 &&
          state.changes.length === 1 && state.changes[0].id === original &&
          author.text.toString() === 'ac' && stored === 'ac', { count: state.changes.length, stored })
      } finally { await newcomer.close().catch(() => {}) }
    } finally { await author.close() }
  }
  for (const mode of ['online', 'second tab', 'reload']) {
    const pid = await createProject(env, owner.jar, 'Reviewer session ' + mode, { 'main.tex': 'abc' })
    await addMember(env, owner, pid, reviewer, 'reviewer')
    const file = await resolveDoc(env, owner.jar, pid, 'main.tex')
    const author = await connectCollab(env, owner.cookie(), pid, file)
    let reason = ''
    const connect = () => connectCollab(env, reviewer.cookie(), pid, file, { onClose: r => { reason = r } })
    const first = await connect()
    let peer = first
    try {
      applyTrackedEdits(author.doc, [{ fromA: 1, toA: 2, insert: '' }], owner.id, 1)
      await waitFor(() => first.text.toString() === 'ac', 'reviewer received owner deletion')
      if (mode === 'reload') await first.close()
      if (mode !== 'online') peer = await connect()
      reason = ''
      const [original] = changesMap(author.doc).keys()
      const copy = new Y.Doc()
      Y.applyUpdate(copy, Y.encodeStateAsUpdate(peer.doc))
      const rec = changesMap(copy).get(original!)!
      if (rec.type !== 'delete') throw Error('Expected deletion')
      changesMap(copy).set('duplicate', { ...rec, userId: reviewer.id, created: { client: copy.clientID, clock: 0 } })
      peer.provider.documentUpdateHandler(Y.encodeStateAsUpdate(copy, Y.encodeStateVector(peer.doc)), null)
      await waitFor(() => reason.startsWith('coltex/suggestion-refused'), 'duplicate refused')
      const single = changesMap(author.doc).size === 1
      await json(env, owner.jar, 'POST', '/projects/' + pid + '/review/changes/reject', { docId: file, ids: [original] })
      await waitFor(() => author.text.toString() === 'abc', 'owner rejection restored the text')
      check('owner rejection restores text after duplicate refusal: ' + mode, single && !changesMap(author.doc).size &&
        await readSource(env, owner.jar, pid, 'main.tex') === 'abc')
    } finally {
      await peer.close().catch(() => {})
      if (peer !== first && mode !== 'reload') await first.close().catch(() => {})
      await author.close()
    }
  }
  const viewerClient = await connectCollab(env, viewer.cookie(), projectId, docId)
  await waitFor(() => (viewerClient.provider as any).unsyncedChanges === 0, 'viewer ws initial', { timeoutMs: 10_000, intervalMs: 5 })
  viewerClient.doc.transact(() => viewerClient.text.insert(0, '% VIEWER_RAW_EDIT\n'))
  await sleep(500)
  wsTokens.viewerRawEditRejected = !ownerDoc.text.toString().includes('VIEWER_RAW_EDIT')
  await viewerClient.close()
  let reviewerRefusal = ''
  const reviewerRaw = await connectCollab(env, reviewer.cookie(), projectId, docId, { onClose: reason => { reviewerRefusal = reason } })
  await waitFor(() => (reviewerRaw.provider as any).unsyncedChanges === 0, 'reviewer raw initial', { timeoutMs: 10_000, intervalMs: 5 })
  reviewerRaw.doc.transact(() => reviewerRaw.text.insert(0, '% REVIEWER_UNTRACKED\n'))
  await sleep(700)
  wsTokens.reviewerUntrackedRejected = !ownerDoc.text.toString().includes('REVIEWER_UNTRACKED')
  wsTokens.reviewerCloseReason = reviewerRefusal
  await reviewerRaw.close().catch(() => {})
  // Live downgrade editor -> viewer closes existing connection and denies further writes.
  let editorCloseReason = ''
  const liveEditor = await connectCollab(env, editor.cookie(), projectId, docId, { onClose: reason => { editorCloseReason = reason } })
  await waitFor(() => (liveEditor.provider as any).unsyncedChanges === 0, 'live editor initial', { timeoutMs: 10_000, intervalMs: 5 })
  const editorMember = (await json<any[]>(env, owner.jar, 'GET', `/projects/${projectId}/members`)).find(m => m.email === editor.email)
  const downgrade = await statusOf(owner, 'PATCH', `/projects/${projectId}/members/${editorMember.userId}`, { role: 'viewer' })
  await waitFor(() => editorCloseReason !== '', 'editor close on downgrade', { timeoutMs: 10_000, intervalMs: 50 }).catch(() => {})
  await sleep(300)
  await liveEditor.close().catch(() => {})
  const viewerAsFormerEditor = await connectCollab(env, editor.cookie(), projectId, docId)
  await waitFor(() => (viewerAsFormerEditor.provider as any).unsyncedChanges === 0, 'former editor viewer initial', { timeoutMs: 10_000, intervalMs: 5 })
  viewerAsFormerEditor.doc.transact(() => viewerAsFormerEditor.text.insert(0, '% FORMER_EDITOR_WRITE\n'))
  await sleep(600)
  wsTokens.liveDowngrade = { closeReason: editorCloseReason, patchStatus: downgrade.status, writeAfterDowngradeRejected: !ownerDoc.text.toString().includes('FORMER_EDITOR_WRITE') }
  await viewerAsFormerEditor.close()
  const restoreRole = await statusOf(owner, 'PATCH', `/projects/${projectId}/members/${editorMember.userId}`, { role: 'editor' })
  wsTokens.roleRestored = restoreRole.status
  // Live removal closes connection and blocks reconnect/API.
  let removedCloseReason = ''
  const liveRemovedDocId = await resolveDoc(env, owner.jar, projectId, 'main.tex')
  const liveRemovedClient = await connectCollab(env, liveRemoved.cookie(), projectId, liveRemovedDocId, { onClose: reason => { removedCloseReason = reason } })
  await waitFor(() => (liveRemovedClient.provider as any).unsyncedChanges === 0, 'live removed initial', { timeoutMs: 10_000, intervalMs: 5 })
  const liveRemovedMember = (await json<any[]>(env, owner.jar, 'GET', `/projects/${projectId}/members`)).find(m => m.email === liveRemoved.email)
  const removeResp = await statusOf(owner, 'DELETE', `/projects/${projectId}/members/${liveRemovedMember.userId}`)
  await waitFor(() => removedCloseReason !== '', 'live removed close', { timeoutMs: 10_000, intervalMs: 50 }).catch(() => {})
  await sleep(300)
  await liveRemovedClient.close().catch(() => {})
  let reconnectRejected = false
  try {
    await connectCollab(env, liveRemoved.cookie(), projectId, docId, { timeoutMs: 4000 })
  } catch { reconnectRejected = true }
  const removedApi = await statusOf(liveRemoved, 'GET', `/projects/${projectId}`)
  wsTokens.liveRemoval = { closeReason: removedCloseReason, removeStatus: removeResp.status, reconnectRejected, apiStatus: removedApi.status }
  matrix.websocket = wsTokens
  for (const fallback of [false, true]) {
    const id = await createProject(env, owner.jar, 'Group revocation ' + fallback)
    const share = async (role: string) => {
      const group = await json<{ id: string }>(env, owner.jar, 'POST', '/groups', { name: 'Group ' + id + role })
      const groupRoot = '/groups/' + group.id
      const invite = await statusOf(owner, 'POST', groupRoot + '/invites', { userId: editor.id })
      const join = await statusOf(editor, 'POST', groupRoot + '/accept')
      const share = await statusOf(owner, 'PUT', '/projects/' + id + groupRoot, { role })
      if ([invite, join, share].some(r => r.status !== 204)) throw new Error('Group fixture setup failed')
      return groupRoot
    }
    if (fallback) await share('viewer')
    const group = await share('editor')
    let closed = false
    const peer = await connectCollab(env, editor.cookie(), id, await resolveDoc(env, owner.jar, id, 'main.tex'),
      { onClose: reason => { if (reason === 'coltex/access-changed') closed = true } })
    try {
      const removed = await statusOf(owner, 'DELETE', group)
      await waitFor(() => closed, 'group revocation closes the editor', { timeoutMs: 5000 })
      const read = await statusOf(editor, 'GET', '/projects/' + id)
      const write = await statusOf(editor, 'POST', '/projects/' + id + '/folders', { path: 'blocked' })
      check('live group revocation ' + (fallback ? 'downgrade' : 'removal'),
        closed && removed.status === 204 && read.status === (fallback ? 200 : 404) && write.status === (fallback ? 403 : 404))
    } finally { await peer.close() }
  }
  const template = await statusOf(viewer, 'GET', '/projects/' + projectId + '/template')
  check('template audience is private to the owner', template.status === 403 &&
    (await statusOf(owner, 'GET', '/projects/' + projectId + '/template')).status === 200)
  // 12) Cross-project isolation.
  const otherProject = await createProject(env, otherOwner.jar, 'OtherSecret ' + runId, { 'main.tex': 'OTHER_PROJECT_SECRET' })
  const isolationStatuses: Record<string, number> = {}
  for (const [name, act] of [['owner', owner], ['editor', editor], ['reviewer', reviewer], ['viewer', viewer]] as const) {
    const r = await statusOf(act, 'GET', `/projects/${otherProject}/files/main.tex`)
    isolationStatuses[name] = r.status
  }
  const otherCompile = await statusOf(nonmember, 'GET', `/projects/${otherProject}/files/main.tex`)
  isolationStatuses.nonmember = otherCompile.status
  matrix.projectIsolation = isolationStatuses
  // 13) Header/CSRF/path/traversal/SVG safety checks.
  const health = await fetch(env.base + '/api/health')
  const healthHeaders = Object.fromEntries(health.headers.entries()); await health.body?.cancel()
  const root = await fetch(env.base + '/')
  const rootHeaders = Object.fromEntries(root.headers.entries()); await root.body?.cancel()
  const headerChecks: any = {
    xContentTypeOptions: healthHeaders['x-content-type-options'], xFrameOptions: healthHeaders['x-frame-options'], referrerPolicy: healthHeaders['referrer-policy'],
    pageCsp: rootHeaders['content-security-policy'], pageHasUnsafeEval: /'unsafe-eval'/.test(rootHeaders['content-security-policy'] ?? ''),
    pageHasUnsafeInlineScript: /script-src[^;]*'unsafe-inline'/.test(rootHeaders['content-security-policy'] ?? ''),
    corsAllowOrigin: healthHeaders['access-control-allow-origin'] ?? null,
  }
  // File user content (SVG) must be sandboxed.
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
  await putFile(env, owner.jar, projectId, 'xss.svg', svg)
  const svgRes = await getFile(env, owner.jar, projectId, 'xss.svg')
  const svgHeaders = Object.fromEntries(svgRes.headers.entries()); await svgRes.body?.cancel()
  headerChecks.svgCsp = svgHeaders['content-security-policy']; headerChecks.svgNosniff = svgHeaders['x-content-type-options']
  // Path traversal rejection.
  const traversal = await fetch(`${env.base}/api/projects/${projectId}/files/..%2f..%2fetc%2fpasswd`, { headers: { cookie: jarCookie(owner.jar) } })
  const traversalBody = await traversal.text()
  headerChecks.traversalStatus = traversal.status
  // Zip slip archive rejected (build a zip with ../ path rewrite like the unit test).
  const zip = new yazl.ZipFile()
  zip.addBuffer(Buffer.from('evil'), 'aa/evil.tex')
  zip.end()
  const zipBuf: Buffer = await new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    zip.outputStream.on('data', (c: Buffer) => chunks.push(c))
    zip.outputStream.on('end', () => resolve(Buffer.concat(chunks)))
    zip.outputStream.on('error', reject)
  })
  const evilZip = Buffer.from(zipBuf.toString('latin1').replaceAll('aa/evil.tex', '../evil.tex'), 'latin1')
  const zipRes = await api(env, owner.jar, 'POST', `/projects/import?name=evil-${runId}`, { body: evilZip, headers: { 'content-type': 'application/zip' } })
  const zipBody = await zipRes.text()
  headerChecks.zipSlipStatus = zipRes.status
  headerChecks.zipSlipBody = zipBody.slice(0, 150)
  // Cross-origin sign-in must be rejected by better-auth origin checking.
  const csrfEmail = `csrf+${runId}@validation.test`
  const csrfUser = await inviteUser(env, admin, csrfEmail, 'Correct-horse-10', { name: 'CSRF' })
  await api(env, csrfUser.jar, 'POST', '/auth/sign-out', { json: {} }).catch(() => {})
  const evilSignIn = await rawSignIn(env, csrfEmail, 'Correct-horse-10', 'http://evil.invalid')
  const evilSignInBody = await evilSignIn.text()
  headerChecks.crossOriginSignInStatus = evilSignIn.status
  headerChecks.crossOriginSignInBody = evilSignInBody.slice(0, 120)
  // Cookie flags from a normal sign-in (do not print the cookie value).
  const loginRes = await rawSignIn(env, csrfEmail, 'Correct-horse-10')
  const cookies = (loginRes.headers as any).getSetCookie?.() ?? []
  await loginRes.body?.cancel()
  headerChecks.cookieFlags = cookies.map((c: string) => ({
    httpOnly: /;\s*HttpOnly/i.test(c), sameSite: /;\s*SameSite=([^;]+)/i.exec(c)?.[1] ?? null, secure: /;\s*Secure/i.test(c), path: /;\s*Path=([^;]+)/i.exec(c)?.[1] ?? null,
  }))
  matrix.headers = headerChecks
  report.sections.permissionMatrix = matrix

  const matrixOk = (() => {
    const expectM = {
      viewProject: { owner: [200], editor: [200], reviewer: [200], viewer: [200], nonmember: [404], removed: [404], adminNonMember: [404], anonymous: [401] },
      viewFile: { owner: [200], editor: [200], reviewer: [200], viewer: [200], nonmember: [404], removed: [404], adminNonMember: [404], anonymous: [401] },
      writeFile: { owner: [204], editor: [204], reviewer: [403], viewer: [403], nonmember: [404], removed: [404], adminNonMember: [404], anonymous: [401] },
      deleteFile: { owner: [204], editor: [204], reviewer: [403], viewer: [403], nonmember: [404], removed: [404], adminNonMember: [404], anonymous: [401] },
      downloadZip: { owner: [200], editor: [200], reviewer: [200], viewer: [200], nonmember: [404], removed: [404], adminNonMember: [404], anonymous: [401] },
      viewBuildPdf: { owner: [200], editor: [200], reviewer: [200], viewer: [200], nonmember: [404], removed: [404], adminNonMember: [404], anonymous: [401] },
      commentCreate: { owner: [201], editor: [201], reviewer: [201], viewer: [201], nonmember: [404], removed: [404], adminNonMember: [404], anonymous: [401] },
      commentReply: { owner: [200], editor: [200], reviewer: [200], viewer: [200], nonmember: [404], removed: [404], adminNonMember: [404], anonymous: [401] },
      trackToggle: { owner: [200], editor: [200], reviewer: [403], viewer: [403], nonmember: [404], removed: [404], adminNonMember: [404], anonymous: [401] },
      projectSettings: { owner: [200], editor: [200], reviewer: [403], viewer: [403], nonmember: [404], removed: [404], adminNonMember: [404], anonymous: [401] },
      historyList: { owner: [200], editor: [200], reviewer: [200], viewer: [200], nonmember: [404], removed: [404], adminNonMember: [404], anonymous: [401] },
      historyCommit: { owner: [200], editor: [200], reviewer: [403], viewer: [403], nonmember: [404], removed: [404], adminNonMember: [404], anonymous: [401] },
      historyLabel: { owner: [201], editor: [201], reviewer: [403], viewer: [403], nonmember: [404], removed: [404], adminNonMember: [404], anonymous: [401] },
      membersList: { owner: [200], editor: [200], reviewer: [200], viewer: [200], nonmember: [404], removed: [404], adminNonMember: [404], anonymous: [401] },
      membersAdd: { owner: [201], editor: [403], reviewer: [403], viewer: [403], nonmember: [404], removed: [404], adminNonMember: [404], anonymous: [401] },
    } as Record<string, Record<string, number[]>>
    for (const [op, expected] of Object.entries(expectM)) {
      for (const [label, want] of Object.entries(expected)) {
        if (!want.includes(matrix[op]?.[label])) return false
      }
    }
    return true
  })()
  check('HTTP project role permission matrix matches product contract', matrixOk && ownerCompile.status === 200 && viewerCompile.status === 200 && nonmemberCompile.status === 404 && anonCompile.status === 401 && matrix.aiSessionRead.nonmember === 404 && matrix.aiSessionRead.removed === 404 && matrix.aiSessionRead.adminNonMember === 404 && matrix.aiSessionRead.anonymous === 401 && matrix.aiBoundary.aiAdminAdmin === 200 && matrix.aiBoundary.aiAdminOwner === 403 && (matrix.aiBoundary.skillListOwner === 200 || matrix.aiBoundary.skillListOwner === 403) && matrix.aiBoundary.skillListAnon === 401, { matrixOk, compile: matrix.compile, ai: { aiSession: matrix.aiSessionRead, boundary: matrix.aiBoundary } })
  check('review decisions: viewer/editor-other boundaries and owner/editor actions match contract', matrix.reviewDecide.owner === 200 && matrix.reviewDecide.editor === 200 && matrix.reviewDecide.reviewer === 403 && matrix.reviewDecide.viewer === 403 && matrix.reviewDecide.nonmember === 404 && matrix.reviewDecideDetail.reviewerOtherEditorSuggestion === 403 && matrix.reviewDecideDetail.ownerUndo === 200 && matrix.reviewDecideDetail.editorReject === 200, matrix.reviewDecideDetail)
  check('member add/remove/transfer permissions', matrix.ownerAddRemoveMember.add === 201 && matrix.ownerAddRemoveMember.remove === 204 && matrix.ownershipTransfer.editorAttempt === 403 && matrix.ownershipTransfer.viewerAttempt === 403 && matrix.ownershipTransfer.ownerAttempt === 204 && matrix.ownershipTransfer.newOwnerRole === 'owner' && matrix.ownershipTransfer.oldOwnerRole === 'editor', matrix.ownershipTransfer)
  check('Git bridge permissions (read all members; write owner/editor only; read-only token cannot push)', gitChecks.owner?.read === 200 && gitChecks.owner?.write === 200 && gitChecks.editor?.read === 200 && gitChecks.editor?.write === 200 && gitChecks.reviewer?.read === 200 && gitChecks.reviewer?.write === 403 && gitChecks.viewer?.read === 200 && gitChecks.viewer?.write === 403 && (gitChecks.nonmemberTokenCreate === 404 || gitChecks.nonmember?.read === 404) && gitChecks.readOnlyToken?.read === 200 && gitChecks.readOnlyToken?.write === 403 && gitChecks.anonymousRead === 401, gitChecks)
  check('MCP requires token, rejects cross-origin, and valid token lists tools', matrix.mcp.noToken === 401 && matrix.mcp.evilOrigin === 403 && matrix.mcp.goodStatus === 200 && Array.isArray(matrix.mcp.goodTools), matrix.mcp)
  check('WebSocket enforces viewer/reviewer rules and live role downgrade/removal', wsTokens.viewerRawEditRejected && wsTokens.reviewerUntrackedRejected && wsTokens.liveDowngrade.patchStatus === 204 && wsTokens.liveDowngrade.closeReason !== '' && wsTokens.liveDowngrade.writeAfterDowngradeRejected && wsTokens.liveRemoval.removeStatus === 204 && wsTokens.liveRemoval.closeReason !== '' && wsTokens.liveRemoval.reconnectRejected && wsTokens.liveRemoval.apiStatus === 404, wsTokens)
  check('cross-project isolation denies non-members on all roles', Object.values(matrix.projectIsolation).every(s => s === 404), matrix.projectIsolation)
  check('security headers, user-content sandbox, path traversal, zip-slip and CSRF origin checks', headerChecks.xContentTypeOptions === 'nosniff' && headerChecks.xFrameOptions === 'DENY' && headerChecks.referrerPolicy === 'same-origin' && headerChecks.pageHasUnsafeEval === false && headerChecks.pageHasUnsafeInlineScript === false && headerChecks.corsAllowOrigin === null && /sandbox/.test(headerChecks.svgCsp ?? '') && headerChecks.svgNosniff === 'nosniff' && headerChecks.traversalStatus >= 400 && headerChecks.zipSlipStatus >= 400 && headerChecks.crossOriginSignInStatus === 403 && loginRes.ok && headerChecks.cookieFlags.length > 0 && headerChecks.cookieFlags.every((f: any) => f.httpOnly && f.sameSite === 'Lax' && f.path === '/'), headerChecks)

  // 14) Account lifecycle: logout, session expiry, password change, suspend, delete.
  async function freshAccount(tag: string, password = 'Correct-horse-11') {
    const email = `${tag}+${runId}@validation.test`
    const user = await inviteUser(env, admin, email, password, { name: tag })
    return { user, email, password }
  }
  {
    const pid = await createProject(env, owner.jar, 'Search across encodings', { 'main.tex': 'search-needle', 'a.bib': Buffer.from([0xe9]) })
    const key = await json<any>(env, owner.jar, 'POST', '/me/git-tokens', { name: 'mixed', uses: ['mcp'], projectIds: [pid] })
    const res = await fetch(env.base + '/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json',
      origin: env.base, authorization: 'Bearer ' + key.token }, body: JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search', arguments: { project: pid, query: 'needle' } },
    }) })
    const result = (await res.json() as any).result
    const text = result?.content?.[0]?.text ?? ''
    check('mixed encoding search keeps hits and reports skipped sources', res.ok && !result?.isError &&
      text.includes('main.tex:1: search-needle') && /Skipped 1 non-UTF-8 .*a\.bib/.test(text), { status: res.status })
  }
  if (flags['review-gate'] === 'true') {
    {
      const files = ['a-delete.tex', 'b-edit.tex', 'c-edit.tex']
      const pid = await createProject(env, owner.jar, 'Git rollback', Object.fromEntries(files.map(p => [p, p])))
      const original = await resolveDoc(env, owner.jar, pid, files[0]!)
      const key = await json<any>(env, owner.jar, 'POST', '/me/git-tokens', { name: 'batch', uses: ['git'], projectIds: [pid] })
      const work = await fs.mkdtemp(path.join(env.dataDir, 'push-'))
      const git = (...args: string[]) => execFileAsync('git', args, { cwd: work, timeout: 60000, env: {
        PATH: process.env.PATH, HOME: work, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0',
        GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.extraHeader', GIT_CONFIG_VALUE_0: 'Authorization: ' + basic('git', key.token),
      } })
      const marker = '/tmp/review-gate-' + pid + '.git'
      try {
        await git('clone', env.base + '/api/git/' + pid + '.git', '.')
        const slot = path.join(work, 'b-edit.tex')
        const push = async (message: string) => {
          await git('add', '-A')
          await git('-c', 'user.email=git@validation.test', '-c', 'user.name=Test', 'commit', '-m', message)
          await git('push', 'origin', 'main')
        }
        await fs.unlink(slot)
        await fs.mkdir(slot)
        await fs.writeFile(path.join(slot, 'part.tex'), 'nested')
        await docker(['exec', server, 'touch', marker + '.armed'])
        await push('nested')
        await docker(['exec', server, 'test', '-e', marker + '.observed'])
        const ref = (await git('ls-remote', 'origin', 'refs/heads/main')).stdout.split(/\s/)[0]
        check('committed Git push survives a deferred post-push sync', ref === (await git('rev-parse', 'HEAD')).stdout.trim() &&
          await readSource(env, owner.jar, pid, 'b-edit.tex/part.tex') === 'nested')
        await fs.unlink(path.join(slot, 'part.tex'))
        await fs.rmdir(slot)
        await fs.writeFile(slot, 'b-edit.tex')
        await push('flat')
        check('Git swaps a file and a directory in both directions', await readSource(env, owner.jar, pid, 'b-edit.tex') === 'b-edit.tex')
        const before = (await git('rev-parse', 'HEAD')).stdout.trim()
        await fs.unlink(path.join(work, files[0]!))
        for (const p of files.slice(1)) await fs.writeFile(path.join(work, p), 'changed')
        await git('-c', 'user.email=git@validation.test', '-c', 'user.name=Test', 'commit', '-am', 'batch')
        await docker(['exec', server, 'touch', marker])
        const refused = git('push', 'origin', 'main').then(() => false, () => true)
        try {
          await waitFor(async () => (await docker(['exec', server, 'test', '-e', marker + '.held'], { allowFailure: true })).code === 0,
            'first Git write')
          if ((await statusOf(owner, 'DELETE', '/me/git-tokens/' + key.id)).status !== 204) throw Error('Git token revocation failed')
        } finally { await docker(['exec', server, 'rm', marker]) }
        const failed = await refused
        const current = await Promise.all(files.map(p => readSource(env, owner.jar, pid, p)))
        const repo = path.join(env.dataDir, 'data/git-bridge', pid + '.git')
        const head = await git('-c', 'safe.directory=' + repo, '--git-dir', repo, 'rev-parse', 'refs/heads/main')
        check('revoking a multi-file Git push rolls back files identity and ref', failed && current.every((s, i) => s === files[i]) &&
          head.stdout.trim() === before && original === await resolveDoc(env, owner.jar, pid, files[0]!), { failed, current })

        // Retry the same batch with a valid credential but an unavailable restore path.
        key.token = (await json<any>(env, owner.jar, 'POST', '/me/git-tokens', { name: 'partial', uses: ['git'], projectIds: [pid] })).token
        await docker(['exec', server, 'touch', marker + '.partial'])
        const partial = await git('push', 'origin', 'main').then(() => false, () => true)
        await docker(['exec', server, 'rm', marker + '.partial'])
        const logs = await docker(['logs', '--tail', '250', server])
        const diagnostic = (logs.stderr + logs.stdout).split('Bulk change rollback incomplete {').at(-1)?.split('}')[0] ?? ''
        const snapshot = /snapshot: '([a-f0-9]{40})'/.exec(diagnostic)?.[1]
        const history = path.join(env.dataDir, 'data/history', pid + '.git')
        const saved = snapshot && await git('-c', 'safe.directory=' + history, '--git-dir', history, 'show', snapshot + ':b-edit.tex')
        check('incomplete Git rollback identifies a readable recovery snapshot', partial && diagnostic.includes(pid) &&
          diagnostic.includes('failedRestores: 1') && !!saved && saved.stdout === 'b-edit.tex' &&
          await readSource(env, owner.jar, pid, 'a-delete.tex') === 'a-delete.tex' &&
          await readSource(env, owner.jar, pid, 'b-edit.tex') === 'changed')
      } finally { await fs.rm(work, { recursive: true, force: true }) }
    }
    for (const mode of ['remove', 'suspend', 'upgrade', 'downgrade'] as const) {
      const changingRole = mode === 'upgrade' || mode === 'downgrade'
      const who = (await freshAccount('gate-' + mode)).user
      const pid = await createProject(env, owner.jar, 'Review gate ' + mode, { 'main.tex': 'a' })
      await addMember(env, owner, pid, who, changingRole ? mode === 'upgrade' ? 'reviewer' : 'editor' : 'viewer')
      const file = await resolveDoc(env, owner.jar, pid, 'main.tex')
      const author = changingRole ? who : owner
      const live = await connectCollab(env, author.cookie(), pid, file)
      const marker = '/tmp/review-gate-' + pid
      const seen = async (suffix: string) => (await docker(['exec', server, 'test', '-e', marker + suffix], { allowFailure: true })).code === 0
      const root = '/projects/' + pid
      try {
        applyTrackedEdits(live.doc, [{ fromA: 0, toA: 0, insert: 'Z' }], author.id, 1)
        await waitFor(() => !live.provider.unsyncedChanges, 'gate proposal acknowledged')
        const ids = [...changesMap(live.doc).keys()]
        const body = { docId: file, start: relPos(live.text, 0, 0), end: relPos(live.text, 1, -1), content: 'queued' }
        await docker(['exec', server, 'touch', marker])
        const result = statusOf(author, 'POST', root + '/review/changes/' + (changingRole ? 'reject' : 'accept'), { docId: file, ids })
        let pending: ReturnType<typeof statusOf> | undefined
        try {
          await waitFor(() => seen('.held'), 'staged decision')
          if (!changingRole) {
            pending = statusOf(who, 'POST', root + '/review/threads', body)
            await waitFor(() => seen('.queued'), 'queued direct write')
          }
          const member = root + '/members/' + who.id
          const update = mode === 'suspend' ? await statusOf(admin, 'PUT', '/admin/users/' + who.id + '/suspended', { suspended: true })
            : mode === 'remove' ? await statusOf(owner, 'DELETE', member)
              : await statusOf(owner, 'PATCH', member, { role: mode === 'upgrade' ? 'editor' : 'reviewer' })
          if (update.status !== 204) throw Error('Failed to change access during staging')
        } finally { await docker(['exec', server, 'rm', marker]) }
        const decision = await result, comment = await pending
        const state = await json<any>(env, owner.jar, 'GET', root + '/review')
        const expected = changingRole ? 'a' : 'Za'
        await waitFor(async () => await readSource(env, owner.jar, pid, 'main.tex') === expected, 'gate result')
        check('staged review access ' + mode, decision.status === 200 && JSON.parse(decision.text).count === 1 &&
          (changingRole || comment?.status === (mode === 'remove' ? 404 : 401)) && !state.threads.length && !state.changes.length &&
          (changingRole || !commentsMap(live.doc).size), { decision: decision.status, comment: comment?.status })
      } finally { await live.close() }
    }
  }
  // Check both protocols with a valid disposable credential before revocation.
  for (const mode of ['suspend', 'admin', 'cli', 'admin-offline', 'cli-offline'] as const) {
    const offline = mode.endsWith('-offline')
    const who = await freshAccount('revoke-' + mode)
    const pid = await createProject(env, who.user.jar, 'Credential lifetime', { 'main.tex': 'original' })
    const file = await resolveDoc(env, who.user.jar, pid, 'main.tex')
    const key = await json<any>(env, who.user.jar, 'POST', '/me/git-tokens', { name: 'validation', uses: ['git', 'mcp'] })
    const statuses = async () => {
      const git = await fetch(env.base + '/api/git/' + pid + '.git/info/refs?service=git-upload-pack',
        { headers: { authorization: basic('git', key.token) } })
      await git.arrayBuffer()
      const mcp = await fetch(env.base + '/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json',
        authorization: 'Bearer ' + key.token }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) })
      await mcp.arrayBuffer()
      return [git.status, mcp.status, (await statusOf(who.user, 'GET', '/projects')).status]
    }
    const before = await statuses()
    let closed = false
    const live = await connectCollab(env, who.user.cookie(), pid, file, { onClose: () => { closed = true } })
    let undoId: string
    try {
      applyTrackedEdits(live.doc, [{ fromA: 0, toA: 0, insert: 'X' }], who.user.id, 1)
      await waitFor(() => !live.provider.unsyncedChanges, 'reset proposal synced')
      const result = await json<any>(env, who.user.jar, 'POST', '/projects/' + pid + '/review/changes/reject', { docId: file })
      undoId = result.undoId
      await waitFor(() => !changesMap(live.doc).size && live.text.toString() === 'original', 'reset decision synced')
      if (offline) await live.close()
      if (mode === 'cli' || mode === 'cli-offline') {
        await docker(['exec', '-e', 'COLTEX_NEW_PASSWORD=Updated-test-42', server, 'node', 'src/cli.ts', 'reset-password', who.email])
        if (!offline) live.text.insert(0, 'STALE')
      } else if (mode === 'admin' || mode === 'admin-offline') {
        await json(env, admin.jar, 'POST', '/admin/users/' + who.user.id + '/password', { password: 'Updated-test-42' })
      } else {
        await json(env, admin.jar, 'PUT', '/admin/users/' + who.user.id + '/suspended', { suspended: true })
      }
      if (!offline) await waitFor(() => closed, 'end old collaboration session', { timeoutMs: 10000, intervalMs: 50 })
    } finally { if (!offline) await live.close() }
    const after = await statuses()
    if (mode === 'suspend') await json(env, admin.jar, 'PUT', '/admin/users/' + who.user.id + '/suspended', { suspended: false })
    const reopened = await statuses()
    const fresh = await signIn(env, who.email, mode === 'suspend' ? who.password : 'Updated-test-42')
    const oldUndo = await statusOf(fresh, 'POST', '/projects/' + pid + '/review/changes/undo', { undoId })
    check('old review handle revoked after ' + mode, !!undoId && oldUndo.status === 404, { status: oldUndo.status })
    const unchanged = await readSource(env, fresh.jar, pid, 'main.tex') === 'original'
    check('session and token revocation ' + mode, before.every(n => n === 200) && after.every(n => n === 401) &&
      reopened.every(n => n === 401) && (offline || closed) && unchanged, { before, after, reopened, offline, closed, unchanged })
  }
  const logoutAcc = await freshAccount('logout')
  await api(env, logoutAcc.user.jar, 'POST', '/auth/sign-out', { json: {} })
  const afterLogout = await statusOf(logoutAcc.user, 'GET', '/projects')
  const expiryAcc = await freshAccount('expiry')
  const pg = await (await import('./lib.ts')).openPg(env)
  await pg.query(`update session set expires_at = now() - interval '1 hour' where user_id = $1`, [expiryAcc.user.id])
  const afterExpiry = await statusOf(expiryAcc.user, 'GET', '/projects')
  await pg.end()
  const pwAcc = await freshAccount('password')
  const secondSession = await signIn(env, pwAcc.email, pwAcc.password)
  const changePw = await statusOf(pwAcc.user, 'POST', '/auth/change-password', { currentPassword: pwAcc.password, newPassword: 'Correct-horse-12', revokeOtherSessions: true })
  const oldSessionAfterPw = await statusOf(pwAcc.user, 'GET', '/projects')
  const secondSessionAfterPw = await statusOf(secondSession, 'GET', '/projects')
  const newLogin = await rawSignIn(env, pwAcc.email, 'Correct-horse-12')
  const suspendAcc = await freshAccount('suspend')
  const suspendRes = await statusOf(admin, 'PUT', `/admin/users/${suspendAcc.user.id}/suspended`, { suspended: true })
  const suspendedSession = await statusOf(suspendAcc.user, 'GET', '/projects')
  const suspendedLogin = await rawSignIn(env, suspendAcc.email, suspendAcc.password)
  const suspendedLoginBody = await suspendedLogin.text()
  const unsuspendRes = await statusOf(admin, 'PUT', `/admin/users/${suspendAcc.user.id}/suspended`, { suspended: false })
  const deleteAcc = await freshAccount('delete')
  const delProject = await createProject(env, deleteAcc.user.jar, 'DeleteMe ' + runId, { 'main.tex': article })
  const deleteRes = await statusOf(admin, 'DELETE', `/admin/users/${deleteAcc.user.id}`)
  const deletedSession = await statusOf(deleteAcc.user, 'GET', '/projects')
  const deletedFilesExists = await fs.access(path.join(env.dataDir, 'data', 'projects', delProject)).then(() => true, () => false)
  report.sections.accountLifecycle = {
    logoutAfterStatus: afterLogout.status, expiredSessionStatus: afterExpiry.status,
    passwordChange: { status: changePw.status, originalSessionAfter: oldSessionAfterPw.status, secondSessionAfter: secondSessionAfterPw.status, newPasswordLogin: newLogin.status },
    suspend: { status: suspendRes.status, existingSessionAfter: suspendedSession.status, loginStatus: suspendedLogin.status, loginBody: suspendedLoginBody.slice(0, 120), unsuspend: unsuspendRes.status },
    deletion: { status: deleteRes.status, existingSessionAfter: deletedSession.status, ownedProjectFilesStillExist: deletedFilesExists },
  }
  const life = report.sections.accountLifecycle
  check('logout and expired sessions are rejected', life.logoutAfterStatus === 401 && life.expiredSessionStatus === 401, { logout: life.logoutAfterStatus, expired: life.expiredSessionStatus })
  check('password change with revokeOtherSessions keeps current session, signs out the other session, and accepts new password', life.passwordChange.status === 200 && life.passwordChange.originalSessionAfter === 200 && life.passwordChange.secondSessionAfter === 401 && life.passwordChange.newPasswordLogin === 200, life.passwordChange)
  check('suspending account signs out sessions; deleting removes owned project files', life.suspend.status === 204 && life.suspend.existingSessionAfter === 401 && life.suspend.loginStatus >= 400 && life.suspend.unsuspend === 204 && life.deletion.status === 204 && life.deletion.existingSessionAfter === 401 && !life.deletion.ownedProjectFilesStillExist, { suspend: life.suspend, deletion: life.deletion })

  // 15) Compiler and deployment isolation inspection.
  const inspect = async (service: string) => JSON.parse((await docker(['inspect', containerName(env, service as any)])).stdout)[0]
  const [srv, cmp, pgI, vk] = await Promise.all([inspect('server'), inspect('compiler'), inspect('postgres'), inspect('valkey')])
  const compilerNetworks = Object.keys(cmp.NetworkSettings.Networks)
  const serverNetworks = Object.keys(srv.NetworkSettings.Networks)
  const postgresNetworks = Object.keys(pgI.NetworkSettings.Networks)
  const valkeyNetworks = Object.keys(vk.NetworkSettings.Networks)
  const compilerEnv = (await docker(['exec', compiler, 'env'])).stdout.split('\n')
  const serverEnvNames = (await docker(['exec', server, 'env'])).stdout.split('\n').map(l => l.split('=')[0])
  const postgresPublished = Object.keys(pgI.NetworkSettings.Ports ?? {}).map(k => pgI.NetworkSettings.Ports[k]?.[0]?.HostPort).filter(Boolean)
  const valkeyPublished = Object.keys(vk.NetworkSettings.Ports ?? {}).map(k => vk.NetworkSettings.Ports[k]?.[0]?.HostPort).filter(Boolean)
  const compilerPostgres = await docker(['exec', compiler, 'node', '-e', "fetch('http://postgres:5432',{signal:AbortSignal.timeout(2500)}).then(()=>console.log('reachable')).catch(e=>console.log('blocked:'+(e.cause?.code||e.code||e.message)))"], { allowFailure: true, timeout: 8000 })
  const compilerInternet = await docker(['exec', compiler, 'node', '-e', "fetch('https://example.com',{signal:AbortSignal.timeout(2500)}).then(r=>console.log('reachable:'+r.status)).catch(e=>console.log('blocked:'+(e.cause?.code||e.code||e.message)))"], { allowFailure: true, timeout: 8000 })
  const backendNetworkName = Object.keys(cmp.NetworkSettings.Networks)[0] ?? ''
  const backendInternal = backendNetworkName ? JSON.parse((await docker(['network', 'inspect', backendNetworkName])).stdout)[0]?.Internal === true : false
  // Benign cross-project file read attempt through TeX from a build.
  const readAttemptProject = await createProject(env, owner.jar, 'SandboxReadAttempt ' + runId, { 'main.tex': '\\documentclass{article}\n\\begin{document}\n\\input{/data/.secret}\n\\input{/etc/passwd}\n\\end{document}\n' })
  const readAttempt = await compile(env, owner.jar, readAttemptProject, {})
  // Cleanup temp project compile cache after deletion.
  const cleanupProject = await createProject(env, owner.jar, 'CleanupSecurity ' + runId, { 'main.tex': article })
  const cleanupCompile = await compile(env, owner.jar, cleanupProject, {})
  const delCleanup = await statusOf(owner, 'DELETE', `/projects/${cleanupProject}`)
  await sleep(1200)
  const workExists = await docker(['exec', compiler, 'sh', '-c', `test -e /work/${cleanupProject} && echo yes || echo no`], { allowFailure: true }).then(r => r.stdout.trim() === 'yes')
  const outputsExists = await fs.access(path.join(env.dataDir, 'data', 'outputs', cleanupProject)).then(() => true, () => false)
  report.sections.compilerAndDeployment = {
    networks: { compiler: compilerNetworks, server: serverNetworks, postgres: postgresNetworks, valkey: valkeyNetworks, backendInternal },
    compilerHardening: { readOnlyRootfs: cmp.HostConfig.ReadonlyRootfs, user: cmp.Config.User, capDrop: cmp.HostConfig.CapDrop, capAdd: cmp.HostConfig.CapAdd, securityOpt: cmp.HostConfig.SecurityOpt, pidsLimit: cmp.HostConfig.PidsLimit, privileged: cmp.HostConfig.Privileged, binds: cmp.HostConfig.Binds, tmpfs: cmp.HostConfig.Tmpfs, dockerSocketMounted: [...(cmp.HostConfig.Binds ?? []), ...(srv.HostConfig.Binds ?? [])].some((b: string) => /docker\.sock/.test(b)) },
    serverHardening: { user: srv.Config.User, privileged: srv.HostConfig.Privileged, readOnlyRootfs: srv.HostConfig.ReadonlyRootfs, binds: srv.HostConfig.Binds },
    compilerEnv: { hasDatabaseUrl: compilerEnv.some(l => l.startsWith('DATABASE_URL=')), hasColtexSecret: compilerEnv.some(l => l.startsWith('COLTEX_SECRET=')), hasValkeyPassword: compilerEnv.some(l => l.startsWith('VALKEY_PASSWORD=')), hasPostgresPassword: compilerEnv.some(l => l.startsWith('POSTGRES_PASSWORD=')) },
    serverEnvNames,
    publishedPorts: { postgres: postgresPublished, valkey: valkeyPublished },
    compilerNetworkProbe: { postgres: (compilerPostgres.stdout + compilerPostgres.stderr).trim(), postgresExit: compilerPostgres.code, internet: (compilerInternet.stdout + compilerInternet.stderr).trim(), internetExit: compilerInternet.code },
    sandboxReadAttempt: { ok: readAttempt.ok, status: readAttempt.body?.status, diagnostics: readAttempt.body?.diagnostics?.map((d: any) => d.message).slice(0, 4) },
    cleanupAfterDelete: { compileStatus: cleanupCompile.body?.status, deleteStatus: delCleanup.status, workDirStillExists: workExists, outputsDirStillExists: outputsExists },
  }
  const cd = report.sections.compilerAndDeployment
  check('compiler is isolated on internal backend network without DB/secret access or internet', compilerNetworks.length === 1 && compilerNetworks[0]!.endsWith('_backend') && cd.networks.backendInternal && !cd.compilerEnv.hasDatabaseUrl && !cd.compilerEnv.hasColtexSecret && cd.compilerNetworkProbe.postgres.startsWith('blocked:') && cd.compilerNetworkProbe.internet.startsWith('blocked:') && !cd.compilerHardening.dockerSocketMounted && cd.compilerHardening.readOnlyRootfs === true && cd.compilerHardening.privileged === false && JSON.stringify(cd.compilerHardening.capDrop) === JSON.stringify(['ALL']) && cd.compilerHardening.pidsLimit === 512, cd)
  check('sandboxed TeX cannot read server secret and deleted project compile caches are cleaned', readAttempt.body?.status === 'failure' && cd.cleanupAfterDelete.deleteStatus === 204 && !cd.cleanupAfterDelete.workDirStillExists && !cd.cleanupAfterDelete.outputsDirStillExists, { readAttempt: cd.sandboxReadAttempt, cleanup: cd.cleanupAfterDelete })

  // 16) Login rate limiting last (throwaway account).
  const rateEmail = `rate+${runId}@validation.test`
  await inviteUser(env, admin, rateEmail, 'Correct-horse-13', { name: 'RateLimit' })
  // Establish a familiar address. Otherwise the third request needs an
  // ALTCHA solution and does not advance the failure counter.
  await signIn(env, rateEmail, 'Correct-horse-13')
  const rateStatuses: number[] = []
  for (let i = 0; i < 6; i++) {
    const res = await fetch(env.base + '/api/auth/sign-in/email', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: env.base }, body: JSON.stringify({ email: rateEmail, password: 'Wrong-password-1' }),
    })
    rateStatuses.push(res.status)
    await res.body?.cancel()
  }
  report.sections.loginRateLimit = { statuses: rateStatuses }
  check('repeated failed sign-ins are rate-limited', rateStatuses.includes(429) && rateStatuses.every(status => status === 401 || status === 429), report.sections.loginRateLimit)

  await ownerDoc.close().catch(() => {})
  report.finishedAt = new Date().toISOString()
  report.ok = report.errors.length === 0 && report.checks.every((c: any) => c.ok)
  await fs.writeFile(outFile, JSON.stringify(report, null, 2))
  console.log(JSON.stringify({ ok: report.ok, outFile, checks: report.checks.length, failed: report.checks.filter((c: any) => !c.ok).map((c: any) => c.name), errors: report.errors.length }))
  setTimeout(() => process.exit(report.ok ? 0 : 1), 50).unref()
  process.exit(report.ok ? 0 : 1)
}

await main()
