// Mounted only by run-review-power-cut.sh in its disposable guest. Block
// real I/O at a known boundary without adding test switches to the server.
import fs from 'node:fs'
import { SaveJournal } from './src/collab/journal.ts'
import { DocService } from './src/collab/docs.ts'
import { LocalProjectStore } from './src/storage/local.ts'

if (process.env.REVIEW_POWER_GUEST !== 'ctpower') throw new Error('Expected the disposable guest')
let active, written = 0
const block = () => {
  fs.writeFileSync('/data/cut-ready', active.point, { flag: 'wx' })
  return new Promise(() => {})
}
const sync = SaveJournal.prototype.syncDirectory
SaveJournal.prototype.syncDirectory = async function () {
  if (active && this.dir.endsWith('/pending-saves') &&
      fs.existsSync(this.dir + '/' + active.project + '-review.pending')) {
    if (active.point === 'sync-rollback') throw Object.assign(new Error('Parent sync failed'), { code: 'EIO' })
    if (active.point === 'durable') {
      await sync.call(this)
      return block()
    }
  }
  await sync.call(this)
  if (!active && fs.existsSync('/data/replay') && !fs.existsSync('/data/recovering')) {
    const project = fs.readFileSync('/data/replay', 'utf8')
    if (fs.readdirSync(this.dir).some(file => file.startsWith(project + '-') && file.endsWith('.pending') &&
        file !== project + '-review.pending')) {
      fs.writeFileSync('/data/recovering', 'replay', { flag: 'wx', flush: true })
      return new Promise(() => {})
    }
  }
}
const batch = SaveJournal.prototype.batch
SaveJournal.prototype.batch = async function (project, entries, validate, commit) {
  if (!fs.existsSync('/data/arm')) return batch.call(this, project, entries, validate, commit)
  const plan = JSON.parse(fs.readFileSync('/data/arm', 'utf8'))
  if (plan.project !== project || entries.length !== plan.files.length) throw new Error('Unexpected decision')
  fs.unlinkSync('/data/arm')
  active = plan
  const result = await batch.call(this, project, entries, async () => {
    await validate()
    if (plan.point === 'draft') await block()
  }, commit)
  if (plan.point === 'replay') {
    fs.writeFileSync('/data/replay', project, { flag: 'wx', flush: true })
    return block()
  }
  if (plan.point === 'published') await block()
  return result
}

const write = LocalProjectStore.prototype.writeFile
LocalProjectStore.prototype.writeFile = async function (project, ...args) {
  if (active?.project === project && active.point === 'partial' && ++written === 2) await block()
  return write.call(this, project, ...args)
}
const save = DocService.prototype.saveState
DocService.prototype.saveState = async function (id, ...args) {
  if (active?.files.some(f => f.id === id)) {
    if (active.point === 'file') await block()
    if (active.point.startsWith('ack-')) {
      fs.writeFileSync('/data/deferred', active.point)
      throw new Error('Simulated database save outage')
    }
  }
  return save.call(this, id, ...args)
}
const finish = SaveJournal.prototype.finish
SaveJournal.prototype.finish = async function (project, ...args) {
  if (active?.project === project && active.point === 'database') await block()
  return finish.call(this, project, ...args)
}
