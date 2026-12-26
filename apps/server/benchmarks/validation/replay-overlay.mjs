// Offline source overlay for a disposable diagnostic stack. Keep the driver,
// dependencies and resource limits fixed when comparing two server revisions.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const [, , ref, output] = process.argv
if (!/^[a-f0-9]{7,40}$/.test(ref) || !output) throw new Error('Expected commit and new output directory')
const cpus = Number(process.env.REPLAY_SERVER_CPUS ?? 1)
if (!(cpus >= 0.25 && cpus <= 2)) throw new Error('Invalid diagnostic CPU limit')
const dir = path.resolve(output)
const revision = execFileSync('git', ['rev-parse', '--verify', ref + '^{commit}'], { encoding: 'utf8' }).trim()
mkdirSync(dir, { mode: 0o700 })
const source = file => execFileSync('git', ['show', revision + ':' + file], { encoding: 'utf8' })
const mounts = []
function edit(file, changes) {
  let code = source(file)
  for (const [before, after] of changes) {
    if (code.split(before).length !== 2) throw new Error('Unexpected source for ' + before)
    code = code.replace(before, () => after)
  }
  const local = path.join(dir, file.replaceAll('/', '-'))
  writeFileSync(local, code)
  mounts.push(local + ':/app/' + file + ':ro')
}
function time(label, expr, project = 'projectId') {
  return [expr, `{ const t = startTiming(); ${expr}; finishTiming(globalThis.stage(${project}, '${label}'), t) }`]
}

const collab = 'apps/server/src/collab/server.ts'
const current = source(collab).includes('new DecisionReplica()')
edit(collab, [
  ["finishTiming('lockWait', queued)\n      return fn()", `finishTiming('lockWait', queued)
      finishTiming(globalThis.stage(projectId, 'Wait'), queued)
      const locked = startTiming()
      return fn().finally(() => finishTiming(globalThis.stage(projectId, 'Held'), locked))`],
  ['if (this.saved.has(document)) return', "if (this.saved.has(document)) { countSoakEvent(globalThis.stage(projectId, 'Clean')); return }"],
  ["finishTiming('commit', start)", "finishTiming('commit', start); finishTiming(globalThis.stage(projectId, 'Commit'), start)"],
  ["finishTiming('encode', encoding)", "finishTiming('encode', encoding); finishTiming(globalThis.stage(projectId, 'Encode'), encoding)"],
  time('Journal', 'await this.journal.stage(projectId, docId, info.base, stateBytes)'),
  time('Disk', 'await store.writeFile(projectId, row.path, text, { updateOnly: true })'),
  time('Database', 'await docs.saveState(docId, stateBytes)'),
  time('Finish', 'await this.journal.finish(projectId, docId)'),
  time('Edit', 'await connection.transact(doc => { result = fn(doc) })'),
  ['await connection.disconnect()\n    }\n  }\n\n  async readDocs', "const t = startTiming(); await connection.disconnect(); finishTiming(globalThis.stage(projectId, 'EditDisconnect'), t)\n    }\n  }\n\n  async readDocs"],
  ['ytext.observe(event => {', 'ytext.observe(event => { const observed = startTiming()'],
  ['    }\n  })\n}', "    }\n    finishTiming('observeText', observed)\n  })\n}"],
  ...current ? [] : [
    ['const { update, result } = prepareDecision(doc, copy => {', "const preparing = startTiming(); const { update, result } = prepareDecision(doc, copy => { finishTiming('reviewReplica', preparing); const deciding = startTiming()"],
    ['const state = Y.encodeStateAsUpdate(copy)', "finishTiming('reviewDecision', deciding); const e = startTiming(); const state = Y.encodeStateAsUpdate(copy); finishTiming('reviewEncode', e)"],
    ['const commit = () => {\n          for (const { doc, update }', 'const commit = () => { const applying = startTiming()\n          for (const { doc, update }'],
    ['publish(plans.map(plan => plan.outcome))', "publish(plans.map(plan => plan.outcome)); finishTiming('reviewApply', applying)"],
  ],
])
const review = 'packages/review/src/index.ts'
const validator = 'const verified = validationReplica(doc, docState, replica)'
if (current) edit(review, [
  ...source(review).includes(validator) ? [
    [validator, validator + "; globalThis.replayCount(verified ? 'validationHit' : 'validationMiss')"],
  ] : [],
  ['const copy = replica?.take(doc) ?? copyFromState(Y.encodeStateAsUpdate(doc))',
    "const cached = replica?.take(doc); globalThis.replayCount(cached ? 'replicaHit' : 'replicaMiss'); const copy = cached ?? copyFromState(Y.encodeStateAsUpdate(doc))"],
])
else edit(review, [])
edit('apps/server/src/history/service.ts', [
  ['if (!opts.before) await this.checkpoint(projectId)', "if (!opts.before) { await this.checkpoint(projectId); finishTiming(globalThis.stage(projectId, 'Checkpoint'), start) }"],
  ['this.pending.delete(projectId)\n    await this.collab?.flushProject(projectId)\n    const head =', "this.pending.delete(projectId)\n    const t = startTiming(); await this.collab?.flushProject(projectId); finishTiming(globalThis.stage(projectId, 'Flush'), t); const snapshotTime = startTiming()\n    const head ="],
  ['message: MESSAGES[kind] ?? \'Edited\',\n      })', "message: MESSAGES[kind] ?? 'Edited',\n      }); finishTiming(globalThis.stage(projectId, 'Snapshot'), snapshotTime)"],
])
edit('apps/server/src/soak-metrics.ts', [
  ['function countSoakEvent(name: string)', 'function countSoakEvent(name: string, amount = 1)'], ['(totals[name] ?? 0) + 1', '(totals[name] ?? 0) + amount'],
  ['let previous =', 'globalThis.replayFinish = finishTiming\nglobalThis.replayCount = countSoakEvent\nlet previous ='],
])
const profile = new URL('replay-profile.mjs', import.meta.url)
writeFileSync(path.join(dir, 'profile.mjs'), readFileSync(profile))
mounts.push(dir + '/profile.mjs:/profile.mjs:ro')
const compose = readFileSync(new URL('compose-validation.yml', import.meta.url), 'utf8')
  .replaceAll('restart: unless-stopped', 'restart: "no"\n    pull_policy: never')
  .replace('  server:\n', '  server:\n    cpus: ' + cpus + '\n    mem_limit: 1536m\n    command: ["node", "--import", "/profile.mjs", "src/index.ts"]\n')
  .replace('    volumes:\n      - ${VAL_DATA_DIR:-/tmp/coltex-validation}/data:/data',
    '    volumes:\n' + mounts.map(m => '      - ' + JSON.stringify(m)).join('\n') + '\n      - ${VAL_DATA_DIR:?}/data:/data')
if (!compose.includes('/profile.mjs:ro')) throw new Error('Missing overlay')
writeFileSync(path.join(dir, 'compose.yml'), compose)
writeFileSync(path.join(dir, 'revision'), revision + '\n')
