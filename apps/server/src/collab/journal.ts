import fs from 'node:fs/promises'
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
  constructor(dir: string) { this.dir = dir }

  private async syncDirectory() {
    const fd = await fs.open(this.dir, 'r')
    try { await fd.sync() } finally { await fd.close() }
  }

  async stage(projectId: string, id: string, previous: string, state: Uint8Array) {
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
    await fs.rm(path.join(this.dir, projectId + '-' + id + '.pending'), { force: true })
    await this.syncDirectory()
  }

  async deleteProject(projectId: string) {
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
