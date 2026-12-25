import fs from 'node:fs/promises'
import path from 'node:path'
import { ProjectId, type FileEntry, type ProjectTree } from '@coltex/shared'
import { BadRequestError, ConflictError, NotFoundError } from '../errors.ts'
import { projectEntries, writeProjectEntries } from './create.ts'
import { cleanPath, isTextPath } from './paths.ts'
import type { S3Client, S3Object } from './s3-client.ts'
import type { ProjectContent, ProjectStore, WriteFileOptions } from './types.ts'

const TMP_SUFFIX = '.coltex-tmp'
/** Marks a folder. A `path/` object would be the usual way, but S3 servers built on a filesystem (SeaweedFS, rclone…) don't list those. */
export const FOLDER_MARKER = '.coltex-folder'

function parentOf(p: string): string {
  const dir = path.posix.dirname(p)
  return dir === '.' ? '' : dir
}

/** `a/b/c` → [`a`, `a/b`] */
function ancestors(p: string): string[] {
  const parts = p.split('/')
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join('/'))
}

// File keys hold ETags. A trailing slash is reserved for managed folders,
// including explicit empty folders with no descendants in the inventory.
type Manifest = Record<string, string>

/**
 * Project files in an S3-compatible bucket: `<prefix>projects/<id>/<path>`.
 * Folders are marked by an empty `<folder>/.coltex-folder` object (and the
 * project itself has one, so an empty project still exists). S3 has no real
 * folders, so anything that removes objects first makes sure the parent
 * folder keeps a marker, the way a directory stays after its last file is
 * deleted.
 *
 * The compiler has no network access and reads sources from
 * DATA_DIR/projects, so `syncForCompile` keeps a local copy of each compiled
 * project there. It only ever replaces or removes files it wrote itself
 * (tracked by ETag in a manifest), never anything else in that directory.
 */
export class S3ProjectStore implements ProjectStore {
  private readonly s3: S3Client
  private readonly prefix: string
  private readonly mirrorRoot: string
  private readonly manifestDir: string
  private readonly mirrorLocks = new Map<string, Promise<unknown>>()

  constructor(opts: { client: S3Client; prefix?: string; mirrorDir: string; manifestDir: string }) {
    this.s3 = opts.client
    this.prefix = opts.prefix ? `${opts.prefix.replace(/^\/+|\/+$/g, '')}/` : ''
    this.mirrorRoot = opts.mirrorDir
    this.manifestDir = opts.manifestDir
  }

  private base(id: string): string {
    return `${this.prefix}projects/${ProjectId.parse(id)}/`
  }

  private key(id: string, p: string): string {
    return this.base(id) + cleanPath(p)
  }

  /** The prefix of everything inside a folder ('' = the project). */
  private folderKey(id: string, p: string): string {
    return p ? `${this.key(id, p)}/` : this.base(id)
  }

  private markerKey(id: string, p: string): string {
    return this.folderKey(id, p) + FOLDER_MARKER
  }

  private async isFile(id: string, p: string): Promise<boolean> {
    return (await this.s3.head(this.key(id, p))) !== null
  }

  private async isFolder(id: string, p: string): Promise<boolean> {
    return (await this.s3.list(this.folderKey(id, p), { max: 1 })).length > 0
  }

  /** Like mkdir -p failing on a file in the way. */
  private async checkAncestors(id: string, p: string): Promise<void> {
    const found = await Promise.all(ancestors(p).map(a => this.isFile(id, a)))
    if (found.some(Boolean)) throw new ConflictError(`A file is in the way of ${p}`)
  }

  /** Keep `p`'s folder in existence after objects in it are removed. */
  private async keepParent(id: string, p: string): Promise<void> {
    await this.s3.put(this.markerKey(id, parentOf(p)), '')
  }

  async createProject(id: string, files: ReadonlyMap<string, ProjectContent>, folders: Iterable<string> = []): Promise<void> {
    const { explicit, entries } = projectEntries(files, folders)
    if (await this.isFolder(id, '')) throw new ConflictError('Project already exists')
    const attempted: string[] = []
    const put = async (key: string, content: string | Buffer) => {
      attempted.push(key)
      await this.s3.put(key, content)
    }
    try {
      await put(this.markerKey(id, ''), '')
      await writeProjectEntries(explicit, f => put(this.markerKey(id, f), ''))
      await writeProjectEntries([...entries], async ([p, content]) =>
        put(this.key(id, p), typeof content === 'function' ? await content() : content),
      [...entries.values()].some(v => typeof v === 'function') ? 1 : 8)
    } catch (err) {
      await this.s3.deleteMany(attempted)
      throw err
    }
  }

  async deleteProject(id: string): Promise<void> {
    await this.s3.deleteMany((await this.s3.list(this.base(id))).map(o => o.key))
    await fs.rm(path.join(this.mirrorRoot, ProjectId.parse(id)), { recursive: true, force: true })
    await fs.rm(this.manifestPath(id), { force: true })
  }

  /** Files (with ETags) and folders, as paths relative to the project. */
  private async objects(id: string): Promise<{ files: Map<string, S3Object>; folders: Set<string> } | null> {
    const base = this.base(id)
    const objects = await this.s3.list(base)
    if (!objects.length) return null
    const files = new Map<string, S3Object>()
    const folders = new Set<string>()
    for (const o of objects) {
      const rel = o.key.slice(base.length)
      if (rel === FOLDER_MARKER) continue
      if (rel.endsWith(`/${FOLDER_MARKER}`)) {
        const folder = rel.slice(0, -FOLDER_MARKER.length - 1)
        folders.add(folder)
        for (const a of ancestors(folder)) folders.add(a)
      } else {
        files.set(rel, o)
        for (const a of ancestors(rel)) folders.add(a)
      }
    }
    return { files, folders }
  }

  async listTree(id: string): Promise<ProjectTree> {
    const found = await this.objects(id)
    if (!found) throw new NotFoundError(`Project ${id} has no files`)
    const files: FileEntry[] = [...found.files].map(([p, o]) => ({ path: p, size: o.size, binary: !isTextPath(p), modifiedAt: o.modified, version: o.etag || undefined }))
    return { files: files.sort((a, b) => a.path.localeCompare(b.path)), folders: [...found.folders].sort() }
  }

  async fileVersion(id: string, p: string): Promise<string | null> {
    const object = await this.s3.head(this.key(id, p))
    if (!object) throw new NotFoundError(`File ${p} not found`)
    return object.etag || null
  }

  async checkFile(id: string, p: string): Promise<void> {
    const clean = cleanPath(p)
    if (await this.s3.head(this.key(id, clean))) return
    if (await this.isFolder(id, clean)) throw new BadRequestError(`${p} is a folder`)
    throw new NotFoundError(`File ${p} not found`)
  }

  async readFile(id: string, p: string): Promise<Buffer> {
    const content = await this.s3.get(this.key(id, p))
    if (content) return content
    if (await this.isFolder(id, cleanPath(p))) throw new BadRequestError(`${p} is a folder`)
    throw new NotFoundError(`File ${p} not found`)
  }

  async writeFile(id: string, p: string, content: Buffer | string, opts: WriteFileOptions = {}): Promise<void> {
    const clean = cleanPath(p)
    if (opts.updateOnly) {
      await this.checkFile(id, clean)
    } else if (await this.isFile(id, clean)) {
      if (opts.createOnly) throw new ConflictError(`${p} already exists`)
    } else {
      if (await this.isFolder(id, clean)) throw new ConflictError(`${p} is a folder`)
      await this.checkAncestors(id, clean)
    }
    await this.s3.put(this.key(id, clean), content)
  }

  async deleteFile(id: string, p: string): Promise<void> {
    const clean = cleanPath(p)
    if (!(await this.isFile(id, clean))) {
      if (await this.isFolder(id, clean)) throw new BadRequestError(`${p} is a folder`)
      return
    }
    await this.keepParent(id, clean)
    await this.s3.delete(this.key(id, clean))
  }

  async createFolder(id: string, p: string): Promise<void> {
    const clean = cleanPath(p)
    if ((await this.isFile(id, clean)) || (await this.isFolder(id, clean))) throw new ConflictError(`${p} already exists`)
    await this.checkAncestors(id, clean)
    await this.s3.put(this.markerKey(id, clean), '')
  }

  async removeEmptyFolder(id: string, p: string): Promise<void> {
    const clean = cleanPath(p)
    const marker = this.markerKey(id, clean)
    const inside = await this.s3.list(this.folderKey(id, clean))
    if (!inside.length) return
    if (inside.some(o => o.key !== marker)) throw new ConflictError('Folder is not empty')
    await this.keepParent(id, clean)
    await this.s3.delete(marker)
  }

  async deleteFolder(id: string, p: string): Promise<void> {
    const clean = cleanPath(p)
    const inside = await this.s3.list(this.folderKey(id, clean))
    if (!inside.length) {
      if (await this.isFile(id, clean)) throw new BadRequestError(`${p} is not a folder`)
      throw new NotFoundError(`Folder ${p} not found`)
    }
    await this.keepParent(id, clean)
    await this.s3.deleteMany(inside.map(o => o.key))
  }

  async move(id: string, from: string, to: string): Promise<void> {
    const src = cleanPath(from)
    const dest = cleanPath(to)
    if (src === dest) return
    if (dest.startsWith(`${src}/`)) throw new BadRequestError('Cannot move a folder into itself')
    const srcIsFile = await this.isFile(id, src)
    const inside = srcIsFile ? [] : await this.s3.list(this.folderKey(id, src))
    if (!srcIsFile && !inside.length) throw new NotFoundError(`${src} not found`)
    if ((await this.isFile(id, dest)) || (await this.isFolder(id, dest))) throw new ConflictError(`${dest} already exists`)
    await this.checkAncestors(id, dest)
    // S3 has no rename: copy, then delete the originals.
    if (srcIsFile) {
      await this.s3.copy(this.key(id, src), this.key(id, dest))
      await this.keepParent(id, src)
      await this.s3.delete(this.key(id, src))
      return
    }
    const from_ = this.folderKey(id, src)
    const to_ = this.folderKey(id, dest)
    // Drain in-flight copies before releasing the project lock. On failure
    // retain the source and only roll back copies whose bytes still match.
    const copied: string[] = []
    try {
      await writeProjectEntries(inside, async o => {
        const target = to_ + o.key.slice(from_.length)
        await this.s3.copy(o.key, target)
        copied.push(target)
      })
      const targets = new Map((await this.s3.list(to_)).map(o => [o.key, o.size]))
      if (targets.size !== inside.length || inside.some(o => targets.get(to_ + o.key.slice(from_.length)) !== o.size)) {
        throw new ConflictError('Incomplete folder copy')
      }
      await this.keepParent(id, src)
    } catch (err) {
      for (const key of copied) {
        try {
          const source = await this.s3.head(from_ + key.slice(to_.length))
          const dest = await this.s3.head(key)
          if (source?.etag && dest?.etag === source.etag && dest.size === source.size) await this.s3.delete(key)
        } catch { console.warn('S3: could not undo one folder copy') }
      }
      throw err
    }
    // No rollback after deletion starts. The complete destination is now authoritative.
    await this.s3.deleteMany(inside.map(o => o.key))
  }

  private manifestPath(id: string): string {
    return path.join(this.manifestDir, `${ProjectId.parse(id)}.json`)
  }

  syncForCompile(id: string): Promise<void> {
    const next = (this.mirrorLocks.get(id) ?? Promise.resolve()).catch(() => {}).then(() => this.mirror(id))
    this.mirrorLocks.set(id, next)
    void next.finally(() => {
      if (this.mirrorLocks.get(id) === next) this.mirrorLocks.delete(id)
    }).catch(() => {})
    return next
  }

  private async readManifest(id: string, dir: string): Promise<Manifest> {
    const data = await fs.readFile(this.manifestPath(id), 'utf8').catch(err => {
      if (err.code === 'ENOENT') return undefined
      throw err
    })
    if (data === undefined) {
      const old = await fs.readdir(dir).catch(err => {
        if (err.code === 'ENOENT') return []
        throw err
      })
      if (!old.length) return Object.create(null)
    }
    try {
      const parsed: unknown = JSON.parse(data ?? 'null')
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) &&
          Object.entries(parsed).every(([p, tag]) => typeof tag === 'string' &&
            (p.endsWith('/') ? tag === '' && cleanPath(p.slice(0, -1)) + '/' === p : cleanPath(p) === p))) {
        return Object.assign(Object.create(null), parsed)
      }
    } catch { /* Discard invalid ownership metadata, never trust its paths. */ }
    // Without the inventory we cannot distinguish stale project files
    // from unrelated local files. Keep the old tree outside the build.
    await fs.mkdir(this.mirrorRoot, { recursive: true })
    const old = await fs.mkdtemp(path.join(this.mirrorRoot, '.invalid-' + id + '-'))
    await fs.rename(dir, path.join(old, 'files')).catch(err => {
      if (err.code !== 'ENOENT') throw err
    })
    console.warn('S3: rebuilding damaged compile cache, previous files in', old)
    return Object.create(null)
  }

  private async writeManifest(id: string, manifest: Manifest) {
    const file = this.manifestPath(id)
    const tmp = file + TMP_SUFFIX
    await fs.mkdir(this.manifestDir, { recursive: true })
    try {
      await fs.writeFile(tmp, JSON.stringify(manifest), { flush: true, mode: 0o600 })
      await fs.rename(tmp, file)
      const fd = await fs.open(this.manifestDir, 'r')
      try { await fd.sync() } finally { await fd.close() }
    } finally { await fs.rm(tmp, { force: true }) }
  }

  private async mirror(id: string): Promise<void> {
    const found = await this.objects(id)
    if (!found) throw new NotFoundError(`Project ${id} has no files`)
    const dir = path.join(this.mirrorRoot, ProjectId.parse(id))
    const previous = await this.readManifest(id, dir)
    const next: Manifest = Object.create(null)
    // Publish ownership before changing files. An interrupted download
    // must not leave an untracked local source or reuse a stale ETag.
    const pending = { ...previous }
    let changed = false
    for (const [p, o] of found.files) {
      if (cleanPath(p) !== p) throw new BadRequestError('Invalid S3 source path')
      if (!o.etag || previous[p] !== o.etag) { pending[p] = ''; changed = true }
    }
    for (const folder of found.folders) {
      if (cleanPath(folder) !== folder) throw new BadRequestError('Invalid S3 folder path')
      const key = folder + '/'
      if (!Object.hasOwn(previous, key)) changed = true
      pending[key] = next[key] = ''
    }
    if (changed) await this.writeManifest(id, pending)

    // The pending inventory also covers interrupted path type changes.
    // Never recursively delete an untracked child.
    const removed = Object.keys(previous).filter(p => !p.endsWith('/') && !found.files.has(p))
    const emptied = new Set(removed.flatMap(p => ancestors(p)))
    for (const key of Object.keys(previous)) {
      if (key.endsWith('/') && !Object.hasOwn(next, key)) {
        emptied.add(key.slice(0, -1))
        changed = true
      }
    }
    for (const p of removed) {
      const full = path.join(dir, p)
      const file = await fs.lstat(full).catch(err => {
        if (!['ENOENT', 'ENOTDIR'].includes(err.code)) throw err
      })
      if (file?.isFile()) await fs.unlink(full)
    }
    for (const folder of [...emptied].sort((a, b) => b.length - a.length)) {
      if (!found.folders.has(folder)) await fs.rmdir(path.join(dir, folder)).catch(err => {
        if (!['ENOENT', 'ENOTEMPTY', 'ENOTDIR'].includes(err.code)) throw err
      })
    }

    await writeProjectEntries([...found.files], async ([p, o]) => {
      const full = path.join(dir, p)
      if (o.etag && previous[p] === o.etag && (await fs.stat(full).catch(() => undefined))?.isFile()) {
        next[p] = o.etag
        return
      }
      // Old inventories recorded files only. Preserve any unaccounted
      // descendants outside the mirror, just like an invalid inventory.
      if ((await fs.lstat(full).catch(() => undefined))?.isDirectory()) {
        await fs.rmdir(full).catch(async err => {
          if (err.code !== 'ENOTEMPTY') throw err
          const old = await fs.mkdtemp(path.join(this.mirrorRoot, '.invalid-' + id + '-'))
          await fs.rename(full, path.join(old, 'files'))
          console.warn('S3: retained previous mirror directory', p, old)
        })
      }
      const content = await this.s3.get(o.key)
      if (!content) throw new ConflictError('Project changed during source download, retry')
      await fs.mkdir(path.dirname(full), { recursive: true })
      try {
        await fs.writeFile(full + TMP_SUFFIX, content)
        await fs.rename(full + TMP_SUFFIX, full)
      } finally { await fs.rm(full + TMP_SUFFIX, { force: true }) }
      next[p] = o.etag
    })
    for (const folder of found.folders) await fs.mkdir(path.join(dir, folder), { recursive: true })

    if (changed || removed.length) await this.writeManifest(id, next)
  }
}
