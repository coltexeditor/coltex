// Mounted only in the disposable permissions stage. No product endpoints
// or timing assumptions about how long a real journal write takes.
import fs from 'node:fs'
import { AsyncLocalStorage } from 'node:async_hooks'
import { setTimeout as sleep } from 'node:timers/promises'
import { LocalProjectStore } from './src/storage/local.ts'
import { GitBridgeService } from './src/gitbridge/service.ts'
import { SaveJournal } from './src/collab/journal.ts'
import { CollabServer } from './src/collab/server.ts'

if (process.env.REVIEW_GATE_FIXTURE !== 'disposable') throw Error('Expected disposable review fixture')
const root = '/tmp/review-gate-'
// Fail the first reconciliation after the armed path has actually landed.
const sync = GitBridgeService.prototype.sync
GitBridgeService.prototype.sync = async function (project) {
  const file = root + project + '.git'
  if (fs.existsSync(file + '.post-sync')) {
    fs.renameSync(file + '.post-sync', file + '.observed')
    throw Error('Fixture post-push sync failure')
  }
  return sync.call(this, project)
}
// Pause after a real store write so revocation cannot race the test.
const write = LocalProjectStore.prototype.writeFile
LocalProjectStore.prototype.writeFile = async function (project, path, ...args) {
  const file = root + project + '.git'
  // This last disposable push fails once during apply and once during rollback.
  if (fs.existsSync(file + '.partial') && (path === 'c-edit.tex' ||
      (path === 'b-edit.tex' && String(args[0]) === 'b-edit.tex'))) throw Error('Fixture storage unavailable')
  await write.call(this, project, path, ...args)
  if (path === 'b-edit.tex/part.tex' && fs.existsSync(file + '.armed')) {
    fs.renameSync(file + '.armed', file + '.post-sync')
  }
  if (path !== 'b-edit.tex' || !fs.existsSync(file)) return
  fs.writeFileSync(file + '.held', '')
  const deadline = Date.now() + 20000
  while (fs.existsSync(file)) {
    if (Date.now() > deadline) throw Error('Git fixture timed out')
    await sleep(20)
  }
  fs.unlinkSync(file + '.held')
}
const direct = new AsyncLocalStorage()
const edit = CollabServer.prototype.editDoc
CollabServer.prototype.editDoc = function (...args) {
  return direct.run(true, () => edit.apply(this, args))
}
const lock = CollabServer.prototype.withLock
CollabServer.prototype.withLock = function (project, run) {
  const result = lock.call(this, project, run)
  if (direct.getStore() && fs.existsSync(root + project + '.held')) fs.writeFileSync(root + project + '.queued', '')
  return result
}
const batch = SaveJournal.prototype.batch
SaveJournal.prototype.batch = function (project, entries, validate, commit) {
  return batch.call(this, project, entries, async () => {
    const file = root + project
    if (fs.existsSync(file)) {
      fs.writeFileSync(file + '.held', '')
      const deadline = Date.now() + 20000
      while (fs.existsSync(file)) {
        if (Date.now() > deadline) throw Error('Review fixture timed out')
        await sleep(20)
      }
      fs.unlinkSync(file + '.held')
    }
    await validate()
  }, commit)
}
