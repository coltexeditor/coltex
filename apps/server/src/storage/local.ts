import fs from 'node:fs/promises'
import path from 'node:path'
import type { BigIntStats } from 'node:fs'
import { eachLimit, ProjectId, type FileEntry, type ProjectTree } from '@coltex/shared'
import { BadRequestError, ConflictError, NotFoundError } from '../errors.ts'
import { projectEntries, writeProjectEntries } from './create.ts'
import { cleanPath, isTextPath } from './paths.ts'
import type { ProjectContent, ProjectStore, WriteFileOptions } from './types.ts'

const TMP_SUFFIX = '.coltex-tmp'
const STAT_CONCURRENCY = 16

// In-place edits can preserve both size and mtime (e.g. a sync tool).
const fileVersion = (s: BigIntStats) => `${s.ino}:${s.mtimeNs}:${s.ctimeNs}:${s.size}`

function errCode(err: unknown): string | undefined {
  return (err as NodeJS.ErrnoException)?.code
}

async function exists(p: string): Promise<boolean> {
  try {
    await fs.lstat(p)
    return true
  } catch {
    return false
  }
}

export class LocalProjectStore implements ProjectStore {
  readonly root: string

  constructor(root: string) {
    this.root = root
  }

  private projectDir(id: string): string {
    ProjectId.parse(id)
    return path.join(this.root, id)
  }

  private resolve(id: string, p: string): string {
    return path.join(this.projectDir(id), cleanPath(p))
  }

  async createProject(id: string, files: ReadonlyMap<string, ProjectContent>, folders: Iterable<string> = []): Promise<void> {
    const base = this.projectDir(id)
    const { directories, entries } = projectEntries(files, folders)
    await fs.mkdir(this.root, { recursive: true })
    // Only roll back a directory we created exclusively.
    try {
      await fs.mkdir(base)
    } catch (err) {
      if (errCode(err) === 'EEXIST') throw new ConflictError('Project directory already exists')
      throw err
    }
    try {
      // Let the filesystem decide which names alias (case, Unicode, etc.).
      for (const dir of directories) await fs.mkdir(path.join(base, dir))
      await writeProjectEntries([...entries], async ([p, content]) => {
        await fs.writeFile(path.join(base, p), typeof content === 'function' ? await content() : content, { flag: 'wx' })
      }, [...entries.values()].some(v => typeof v === 'function') ? 1 : 8)
    } catch (err) {
      await fs.rm(base, { recursive: true, force: true })
      if (errCode(err) === 'EEXIST' || errCode(err) === 'EISDIR' || errCode(err) === 'ENOTDIR') {
        const full = (err as NodeJS.ErrnoException).path
        const name = full ? path.relative(base, full) : 'unknown'
        throw new ConflictError(`Conflicting file or folder name: ${name}`)
      }
      throw err
    }
  }

  // A read-only mount must fail before the database cascade. Checking access
  // needs no free blocks, so a full volume can still be reclaimed.
  async checkDeletable(id: string) {
    for (const dir of [this.root, this.projectDir(id)]) {
      await fs.access(dir, fs.constants.W_OK).catch(err => {
        if (err.code !== 'ENOENT') throw err
      })
    }
  }

  async deleteProject(id: string): Promise<void> {
    await fs.rm(this.projectDir(id), { recursive: true, force: true })
  }

  async listTree(id: string): Promise<ProjectTree> {
    const base = this.projectDir(id)
    const paths: string[] = []
    const folders: string[] = []
    const rel = (full: string) => path.relative(base, full).split(path.sep).join('/')
    const walk = async (dir: string) => {
      for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) {
          folders.push(rel(full))
          await walk(full)
        } else if (entry.isFile() && !entry.name.endsWith(TMP_SUFFIX)) {
          paths.push(rel(full))
        }
      }
    }
    const files: FileEntry[] = new Array(paths.length)
    try {
      await walk(base)
      await eachLimit(paths, STAT_CONCURRENCY, async (p, index) => {
        const stat = await fs.stat(path.join(base, p), { bigint: true })
        files[index] = {
          path: p,
          size: Number(stat.size),
          binary: !isTextPath(p),
          modifiedAt: Number(stat.mtimeMs),
          version: fileVersion(stat),
        }
      })
    } catch (err) {
      if (errCode(err) === 'ENOENT') throw new NotFoundError(`Project ${id} has no files`)
      throw err
    }
    return { files: files.sort((a, b) => a.path.localeCompare(b.path)), folders: folders.sort() }
  }

  async fileVersion(id: string, p: string): Promise<string> {
    const stat = await fs.stat(this.resolve(id, p), { bigint: true })
    return fileVersion(stat)
  }

  async checkFile(id: string, p: string): Promise<void> {
    const full = this.resolve(id, p)
    try {
      const stat = await fs.stat(full)
      if (stat.isDirectory()) throw new BadRequestError(`${p} is a folder`)
      // Match readFile's permission errors without transferring the file's bytes.
      await fs.access(full, fs.constants.R_OK)
    } catch (err) {
      if (err instanceof BadRequestError) throw err
      if (errCode(err) === 'ENOENT') throw new NotFoundError(`File ${p} not found`)
      if (errCode(err) === 'EISDIR') throw new BadRequestError(`${p} is a folder`)
      throw err
    }
  }

  async snapshotFile(id: string, p: string, destination: string): Promise<void> {
    await fs.copyFile(this.resolve(id, p), destination, fs.constants.COPYFILE_FICLONE | fs.constants.COPYFILE_EXCL)
  }

  async readFile(id: string, p: string): Promise<Buffer> {
    try {
      return await fs.readFile(this.resolve(id, p))
    } catch (err) {
      if (errCode(err) === 'ENOENT') throw new NotFoundError(`File ${p} not found`)
      if (errCode(err) === 'EISDIR') throw new BadRequestError(`${p} is a folder`)
      throw err
    }
  }

  /** mkdir -p for a file's parent, reporting a clash with an existing file as a conflict. */
  private async ensureParent(full: string, p: string): Promise<void> {
    try {
      await fs.mkdir(path.dirname(full), { recursive: true })
    } catch (err) {
      if (errCode(err) === 'EEXIST' || errCode(err) === 'ENOTDIR') {
        throw new ConflictError(`A file is in the way of ${p}`)
      }
      throw err
    }
  }

  async writeFile(id: string, p: string, content: Buffer | string, opts: WriteFileOptions = {}): Promise<void> {
    const full = this.resolve(id, p)
    if (opts.updateOnly) {
      await this.checkFile(id, p)
    } else {
      await this.ensureParent(full, p)
      const stat = await fs.stat(full).catch(() => undefined)
      if (stat?.isDirectory()) throw new ConflictError(`${p} is a folder`)
      if (stat && opts.createOnly) throw new ConflictError(`${p} already exists`)
    }
    const tmp = `${full}${TMP_SUFFIX}`
    try {
      await fs.writeFile(tmp, content, { flush: true })
      await fs.rename(tmp, full)
      // A synced temporary file does not make its new directory entry
      // durable. Do this before the collaboration redo record can retire.
      const dir = await fs.open(path.dirname(full), 'r')
      try { await dir.sync() } finally { await dir.close() }
    } finally {
      await fs.rm(tmp, { force: true })
    }
  }

  async deleteFile(id: string, p: string): Promise<void> {
    const full = this.resolve(id, p)
    const stat = await fs.stat(full).catch(() => undefined)
    if (stat?.isDirectory()) throw new BadRequestError(`${p} is a folder`)
    await fs.rm(full, { force: true })
  }

  async createFolder(id: string, p: string): Promise<void> {
    const full = this.resolve(id, p)
    if (await exists(full)) throw new ConflictError(`${p} already exists`)
    await this.ensureParent(full, p)
    await fs.mkdir(full)
  }

  async removeEmptyFolder(id: string, p: string): Promise<void> {
    try { await fs.rmdir(this.resolve(id, p)) }
    catch (err) {
      if (errCode(err) === 'ENOENT') return
      if (errCode(err) === 'ENOTEMPTY' || errCode(err) === 'EEXIST') throw new ConflictError('Folder is not empty')
      throw err
    }
  }

  async deleteFolder(id: string, p: string): Promise<void> {
    const full = this.resolve(id, p)
    const stat = await fs.stat(full).catch(() => undefined)
    if (!stat) throw new NotFoundError(`Folder ${p} not found`)
    if (!stat.isDirectory()) throw new BadRequestError(`${p} is not a folder`)
    await fs.rm(full, { recursive: true, force: true })
  }

  async move(id: string, from: string, to: string): Promise<void> {
    const src = cleanPath(from)
    const dest = cleanPath(to)
    if (src === dest) return
    if (dest.startsWith(`${src}/`)) throw new BadRequestError('Cannot move a folder into itself')
    const srcFull = this.resolve(id, src)
    const destFull = this.resolve(id, dest)
    if (!(await exists(srcFull))) throw new NotFoundError(`${src} not found`)
    // rename(2) silently replaces files, so check first. A concurrent create could
    // still race us; acceptable for a single-writer-per-project editor.
    const destStat = await fs.lstat(destFull).catch(() => undefined)
    // On case-insensitive filesystems (macOS) `Main.tex` → `main.tex` finds itself.
    const sameEntry = destStat && destStat.ino === (await fs.lstat(srcFull)).ino
    if (destStat && !sameEntry) throw new ConflictError(`${dest} already exists`)
    await this.ensureParent(destFull, dest)
    await fs.rename(srcFull, destFull)
  }

  async syncForCompile(): Promise<void> {}
}
