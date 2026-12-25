import fs from 'node:fs/promises'
import { ReviewUncertainError } from '../errors.ts'
import { renameSync } from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import * as Y from 'yjs'
import type { DocService } from './docs.ts'
import type { ProjectStore } from '../storage/types.ts'

export const contentHash = (content: string | Uint8Array) => createHash('sha256').update(content).digest('hex')

/** Single-server redo log. Keep the exact Yjs item ids across the two independent commits.
 * The data volume is private to the API, outside the project and compiler mounts. */
export class SaveJournal {
  private readonly dir: string
  private readonly batches = new Map<string, string>()
  constructor(dir: string) { this.dir = dir }

  hasReviewBatch(projectId: string) {
    return [...this.batches.values()].includes(path.join(this.dir, projectId + '-review.pending'))
  }

  private async syncDirectory() {
    const fd = await fs.open(this.dir, 'r')
    try { await fd.sync() } finally { await fd.close() }
  }

  private retract(folder: string, tmp: string) {
    renameSync(folder, tmp)
  }

  // Publish a complete set with one rename. A crash before the rename
  // leaves disposable drafts. After it, normal per-document recovery applies
  // even when only some of the files made it to storage.
  async batch(projectId: string, entries: { id: string; previous: string; state: Uint8Array }[],
    validate: () => Promise<void>, commit: () => void) {
    await fs.mkdir(this.dir, { recursive: true, mode: 0o700 })
    const prefix = path.join(this.dir, projectId + '-review')
    const tmp = prefix + '.tmp'
    const folder = prefix + '.pending'
    await fs.mkdir(tmp, { mode: 0o700 })
    let published = false
    try {
      const draft = new SaveJournal(tmp)
      for (const entry of entries) await draft.stage(projectId, entry.id, entry.previous, entry.state)
      await validate()
      // No yield between checking the live revision and publishing the group.
      renameSync(tmp, folder)
      published = true
      // The document write gates and project lock stay held across fsync.
      // Do not change live text or consume an undo until the group is durable.
      let uncertain = false
      try {
        await this.syncDirectory()
      } catch (error) {
        // Retract the whole group. If even the retraction fails, live state
        // must still agree with what startup would replay from this volume.
        try {
          this.retract(folder, tmp)
          published = false
        } catch { /* retry the directory barrier on the published group */ }
        try { await this.syncDirectory() } catch { uncertain = true }
        if (!published && !uncertain) throw error
      }
      if (published) {
        for (const { id } of entries) this.batches.set(id, folder)
        commit()
      }
      if (uncertain) {
        console.error('Review journal durability unconfirmed')
        throw new ReviewUncertainError(published)
      }
    } finally {
      if (!published) await fs.rm(tmp, { recursive: true, force: true }).catch(() => {
        console.error('Review journal draft cleanup failed')
      })
    }
  }

  async stage(projectId: string, id: string, previous: string, state: Uint8Array): Promise<void> {
    const folder = this.batches.get(id)
    if (folder) return new SaveJournal(folder).stage(projectId, id, previous, state)
    await fs.mkdir(this.dir, { recursive: true, mode: 0o700 })
    const tmp = path.join(this.dir, projectId + '-' + id + '.tmp')
    try {
      await fs.writeFile(tmp, Buffer.concat([Buffer.from(previous, 'hex'), state]), { mode: 0o600, flush: true })
      await fs.rename(tmp, path.join(this.dir, projectId + '-' + id + '.pending'))
      await this.syncDirectory()
    } finally {
      await fs.rm(tmp, { force: true })
    }
  }

  async finish(projectId: string, id: string) {
    const folder = this.batches.get(id)
    if (folder) {
      await new SaveJournal(folder).finish(projectId, id)
      this.batches.delete(id)
      if (![...this.batches.values()].includes(folder)) {
        await fs.rmdir(folder)
        await this.syncDirectory()
      }
      return
    }
    await fs.rm(path.join(this.dir, projectId + '-' + id + '.pending'), { force: true })
    await this.syncDirectory()
  }

  async deleteProject(projectId: string) {
    const folder = path.join(this.dir, projectId + '-review.pending')
    for (const [id, batch] of this.batches) if (batch === folder) this.batches.delete(id)
    await fs.rm(folder, { recursive: true, force: true })
    // The explicit deletion callback runs after the DB cascade removed document ids.
    for (const file of await fs.readdir(this.dir).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return []
      throw error
    })) {
      if (file.startsWith(projectId + '-') && /^[a-zA-Z0-9]{12}-[a-z0-9]{16}\.(tmp|pending)$/.test(file)) {
        await fs.rm(path.join(this.dir, file), { force: true })
      }
    }
  }

  /** Run before accepting requests. Never recreate a removed path or overwrite unrelated edits. */
  async recover(docs: DocService, store: ProjectStore) {
    await fs.mkdir(this.dir, { recursive: true, mode: 0o700 })
    // Move each committed entry to the ordinary log before recovery.
    // Interrupted expansion can be resumed, including an empty directory.
    for (const name of await fs.readdir(this.dir)) {
      if (!/^[a-zA-Z0-9]{12}-review\.(tmp|pending)$/.test(name)) continue
      const folder = path.join(this.dir, name)
      if (name.endsWith('.tmp')) {
        await fs.rm(folder, { recursive: true, force: true })
        continue
      }
      for (const file of await fs.readdir(folder)) {
        if (!file.startsWith(name.slice(0, 13)) || !/^[a-zA-Z0-9]{12}-[a-z0-9]{16}\.(pending|tmp)$/.test(file)) {
          throw new Error('Unexpected review journal entry')
        }
        await fs.rename(path.join(folder, file), path.join(this.dir, file))
      }
      await this.syncDirectory()
      await fs.rmdir(folder)
      await this.syncDirectory()
    }
    const deferred = new Map<string, { projectId: string; state: Uint8Array }>()
    for (const file of await fs.readdir(this.dir)) {
      if (/^[a-zA-Z0-9]{12}-[a-z0-9]{16}\.tmp$/.test(file)) {
        await fs.rm(path.join(this.dir, file))
        continue
      }
      if (!/^[a-zA-Z0-9]{12}-[a-z0-9]{16}\.pending$/.test(file)) continue
      const id = file.slice(13, 29)
      const row = await docs.get(id)
      if (!row) {
        // Deletion can commit before its cleanup callback runs. Keep the
        // original bytes for diagnosis without replaying a deleted document.
        const quarantine = await fs.mkdtemp(path.join(this.dir, 'orphan-'))
        await fs.rename(path.join(this.dir, file), path.join(quarantine, file))
        const fd = await fs.open(quarantine, 'r')
        try { await fd.sync() } finally { await fd.close() }
        await this.syncDirectory()
        console.warn('save recovery: quarantined orphan record', file, path.basename(quarantine))
        continue
      }
      if (row.projectId !== file.slice(0, 12)) throw new Error('Save journal project mismatch: ' + file)
      const bytes = await fs.readFile(path.join(this.dir, file))
      const state = bytes.subarray(32)
      // Even a committed database row can coexist with the previous
      // file after a crash. Replay only over the recorded base.
      const doc = new Y.Doc()
      try {
        Y.applyUpdate(doc, state)
        const text = doc.getText('content').toString()
        const disk = await store.readFile(row.projectId, row.path)
        if (disk.toString('utf8') !== text) {
          if (contentHash(disk) !== bytes.subarray(0, 32).toString('hex')) {
            throw new Error(`Pending save conflicts with project storage for document ${id}`)
          }
          try {
            await store.writeFile(row.projectId, row.path, text, { updateOnly: true })
          } catch (err) {
            if (!['ENOSPC', 'EDQUOT', 'EROFS'].includes((err as NodeJS.ErrnoException).code ?? '')) throw err
            // Keep the redo record, but allow the API to start so space can be freed.
            deferred.set(id, { projectId: row.projectId, state })
            continue
          }
        }
        if (!row.state || !Buffer.from(row.state).equals(state)) await docs.saveState(id, state)
      } finally {
        doc.destroy()
      }
      await this.finish(row.projectId, id)
    }
    return deferred
  }
}
