// Mounted only in the disposable permissions stage. No product endpoints
// or timing assumptions about how long a real journal write takes.
import fs from 'node:fs'
import { AsyncLocalStorage } from 'node:async_hooks'
import { setTimeout as sleep } from 'node:timers/promises'
import { SaveJournal } from './src/collab/journal.ts'
import { CollabServer } from './src/collab/server.ts'

if (process.env.REVIEW_GATE_FIXTURE !== 'disposable') throw Error('Expected disposable review fixture')
const root = '/tmp/review-gate-'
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
