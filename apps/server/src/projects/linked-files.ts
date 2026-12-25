import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { and, eq, inArray } from 'drizzle-orm'
import { OUTPUT, type CompileResult, type LinkedFile, type LinkedFileSource, type LinkStatus, type ProjectMeta } from '@coltex/shared'
import { verifyWriter } from '../auth/live.ts'
import type { CollabHooks } from '../collab/server.ts'
import type { Db } from '../db/client.ts'
import { linkedFiles, user } from '../db/schema.ts'
import { BadRequestError, ConflictError, NotFoundError } from '../errors.ts'
import type { HistoryService } from '../history/service.ts'
import { cleanPath, isTextPath } from '../storage/paths.ts'
import type { ProjectStore } from '../storage/types.ts'
import type { ProjectService } from './service.ts'
import { fetchPublicUrl, MAX_LINKED_BYTES, type FetchedFile } from './url-fetch.ts'

const digest = (data: Buffer | string) => createHash('sha256').update(data).digest('hex')
const urlInterval = 10 * 60_000
type Row = typeof linkedFiles.$inferSelect

/**
 * Files added from elsewhere, as Overleaf's linked files: a URL, a file of
 * another project, or another project's compiled PDF. The person adding or
 * refreshing one needs access to the source themselves; refreshing fetches it
 * again and overwrites the file (a normal write: collab, history).
 */
export class LinkedFileService {
  // Only remember recent normal builds. Background sync must never launch TeX.
  private readonly pdfs = new Map<string, { root: string; build: string }>()
  notePdf(projectId: string, root: string, build: string) {
    this.pdfs.delete(projectId)
    this.pdfs.set(projectId, { root, build })
    if (this.pdfs.size > 256) this.pdfs.delete(this.pdfs.keys().next().value!)
  }

  private readonly db: Db
  private readonly store: ProjectStore
  private readonly collab: CollabHooks
  private readonly history: HistoryService
  private readonly projects: ProjectService
  private readonly outputsDir: string
  /** Builds a project the way the editor does (shared one-build-per-project queue). */
  private readonly compile: (projectId: string, userId: string) => Promise<CompileResult>
  private readonly fetchUrl: (url: string) => Promise<FetchedFile>

  constructor(deps: {
    db: Db
    store: ProjectStore
    collab: CollabHooks
    history: HistoryService
    projects: ProjectService
    outputsDir: string
    compile: (projectId: string, userId: string) => Promise<CompileResult>
    fetchUrl?: (url: string) => Promise<FetchedFile>
  }) {
    this.db = deps.db
    this.store = deps.store
    this.collab = deps.collab
    this.history = deps.history
    this.projects = deps.projects
    this.outputsDir = deps.outputsDir
    this.compile = deps.compile
    this.fetchUrl = deps.fetchUrl ?? (url => fetchPublicUrl(url))
  }

  async list(projectId: string): Promise<LinkedFile[]> {
    const rows = await this.db
      .select({ link: linkedFiles, name: user.name })
      .from(linkedFiles)
      .leftJoin(user, eq(user.id, linkedFiles.userId))
      .where(eq(linkedFiles.projectId, projectId))
    return rows.map(({ link, name }) => toLinkedFile(link, name)).sort((a, b) => a.path.localeCompare(b.path))
  }

  /** Compare saved project files on demand without syncing, compiling or contacting a URL. */
  async status(projectId: string, userId: string, rawPath: string): Promise<LinkStatus> {
    const target = cleanPath(rawPath)
    const [row] = await this.db.select().from(linkedFiles)
      .where(and(eq(linkedFiles.projectId, projectId), eq(linkedFiles.path, target)))
    if (row?.kind !== 'project_file' || !row.sourceProjectId || !row.sourcePath) return 'unknown'
    try {
      await this.projects.requireAccess(row.sourceProjectId, userId, 'viewer')
      const local = digest(await this.store.readFile(projectId, target))
      const version = await this.store.fileVersion?.(row.sourceProjectId, row.sourcePath)
      const source = version && version === row.sourceVersion && row.syncedHash
        ? row.syncedHash : digest(await this.store.readFile(row.sourceProjectId, row.sourcePath))
      if (local === source) return 'current'
      if (!row.syncedHash) return 'unknown'
      return local === row.syncedHash ? 'refresh' : 'conflict'
    } catch {
      return 'unknown'
    }
  }

  /** Add a file (or replace one) from a source, and remember where it came from. */
  async link(projectId: string, userId: string, rawPath: string, source: LinkedFileSource): Promise<LinkedFile> {
    const target = cleanPath(rawPath)
    if (source.kind !== 'url' && source.projectId === projectId) throw new BadRequestError('Choose a file from a different project')
    const { data, sourceProjectName, version } = await this.fetchSource(userId, source)
    const syncedHash = digest(data)
    const values = {
      projectId,
      path: target,
      kind: source.kind,
      url: source.kind === 'url' ? source.url : null,
      sourceProjectId: source.kind === 'url' ? null : source.projectId,
      sourceProjectName,
      syncedHash,
      sourceVersion: version,
      sourcePath: source.kind === 'project_file' ? cleanPath(source.path) : null,
      userId,
      updatedAt: new Date(),
    }
    const row = await this.collab.mutate(projectId, async () => {
      if (source.kind !== 'url') await this.projects.requireAccess(source.projectId, userId, 'viewer')
      await verifyWriter(this.projects, projectId, userId)
      await this.collab.checkReplacement(projectId, target, data)
      await this.store.writeFile(projectId, target, data)
      if (isTextPath(target)) await this.collab.afterWrite(projectId, target, data)
      const [created] = await this.db.insert(linkedFiles).values(values)
        .onConflictDoUpdate({ target: [linkedFiles.projectId, linkedFiles.path], set: values }).returning()
      return created!
    })
    await this.notify(projectId, userId)
    return toLinkedFile(row, await this.userName(userId))
  }

  async refresh(projectId: string, userId: string, rawPath: string, revision?: string): Promise<LinkedFile> {
    const target = cleanPath(rawPath)
    const [row] = await this.db.select().from(linkedFiles).where(and(eq(linkedFiles.projectId, projectId), eq(linkedFiles.path, target)))
    if (!row) throw new NotFoundError(`${target} is not a linked file`)
    return this.update(row, userId, false, revision)
  }

  /** One bounded batch from a visible editor. Never use a link creator's credentials. */
  async sync(projectId: string, userId: string, paths: string[]): Promise<LinkedFile[]> {
    const rows = await this.db.select().from(linkedFiles)
      .where(and(eq(linkedFiles.projectId, projectId), inArray(linkedFiles.path, paths)))
    // Access is checked as this user for each distinct source project, once
    // per batch; manual link/refresh calls keep their own fresh check.
    const sources = new Map<string, Promise<ProjectMeta>>()
    const access = (sourceProjectId: string) => {
      let pending = sources.get(sourceProjectId)
      if (!pending) {
        pending = this.projects.requireAccess(sourceProjectId, userId, 'viewer').then(r => r.project)
        sources.set(sourceProjectId, pending)
      }
      return pending
    }
    const results: LinkedFile[] = []
    for (const row of rows) {
      try {
        results.push(await this.update(row, userId, true, undefined, access))
      } catch {
        results.push({ ...toLinkedFile(row, null), sync: 'unavailable' })
      }
    }
    return results
  }

  private async update(
    row: Row,
    userId: string,
    automatic: boolean,
    revision?: string,
    access?: (sourceProjectId: string) => Promise<ProjectMeta>,
  ): Promise<LinkedFile> {
    const { projectId, path: target } = row
    const link = toLinkedFile(row, automatic || !row.userId ? null : await this.userName(row.userId))
    let source: LinkedFileSource
    if (row.kind === 'url') source = { kind: 'url', url: row.url! }
    else if (!row.sourceProjectId) throw new BadRequestError(`The project ${target} came from no longer exists`)
    else if (row.kind === 'project_file') source = { kind: 'project_file', projectId: row.sourceProjectId, path: row.sourcePath! }
    else source = { kind: 'project_output', projectId: row.sourceProjectId }

    if (automatic && source.kind === 'url') {
      // Do not silently start contacting URLs imported before automatic sync existed.
      if (!row.syncedHash) return { ...link, sync: 'pending' }
      if (Date.now() - Number(row.sourceVersion) < urlInterval) return { ...link, sync: 'current' }
    }
    let buildId: string | undefined
    let sourceProject: ProjectMeta | undefined
    if (automatic && source.kind !== 'url') {
      sourceProject = access ? await access(source.projectId) : (await this.projects.requireAccess(source.projectId, userId, 'viewer')).project
      if (source.kind === 'project_output') {
        const pdf = this.pdfs.get(sourceProject.id)
        if (!pdf || pdf.root !== sourceProject.rootFile) return { ...link, sync: 'pending' }
        buildId = pdf.build
        if (row.sourceVersion === buildId) return { ...link, sync: 'current' }
      } else if (row.syncedHash && row.sourceVersion && this.store.fileVersion &&
        await this.store.fileVersion(sourceProject.id, source.path) === row.sourceVersion) {
        return { ...link, sync: 'current' }
      }
    }
    const { data, sourceProjectName, version } = await this.fetchSource(userId, source, buildId, sourceProject)
    const hash = digest(data)
    const where = and(eq(linkedFiles.projectId, projectId), eq(linkedFiles.path, target))
    const result = await this.collab.mutate(projectId, async (): Promise<LinkedFile> => {
      // The link could have moved, been replaced or been synced during the fetch.
      const [current] = await this.db.select().from(linkedFiles).where(where)
      if (!current || current.updatedAt.getTime() !== row.updatedAt.getTime() || current.syncedHash !== row.syncedHash ||
        current.sourceVersion !== row.sourceVersion) return { ...link, sync: 'pending' }
      const local = await this.store.readFile(projectId, target)
      const localHash = digest(local)
      const changed = localHash !== hash
      const token = digest(JSON.stringify([projectId, target, row.updatedAt, localHash, hash]))
      if (changed && localHash !== row.syncedHash && token !== revision) {
        return { ...link, sync: 'conflict', revision: token }
      }
      if (changed) {
        if (source.kind !== 'url') await this.projects.requireAccess(source.projectId, userId, 'viewer')
        await verifyWriter(this.projects, projectId, userId)
        await this.collab.checkReplacement(projectId, target, data)
        await this.store.writeFile(projectId, target, data)
        if (isTextPath(target)) {
          try {
            await this.collab.afterWrite(projectId, target, data, local.toString())
          } catch (error) {
            if (error instanceof ConflictError) return { ...link, sync: 'conflict' }
            throw error
          }
        }
      }
      const [updated] = await this.db.update(linkedFiles).set({
        updatedAt: changed ? new Date() : row.updatedAt, syncedHash: hash,
        sourceVersion: version, sourceProjectName: sourceProjectName ?? row.sourceProjectName,
      }).where(where).returning()
      return { ...toLinkedFile(updated!, link.linkedBy), sync: changed ? 'updated' : 'current' }
    })
    if (result.sync === 'updated') await this.notify(projectId, userId)
    return result
  }

  /** A file or folder was renamed or moved: links inside follow. Call inside `collab.mutate`. */
  async followMove(projectId: string, from: string, to: string): Promise<void> {
    const rows = await this.db.select().from(linkedFiles).where(eq(linkedFiles.projectId, projectId))
    for (const row of rows) {
      const moved = row.path === from ? to : row.path.startsWith(`${from}/`) ? to + row.path.slice(from.length) : null
      if (moved) {
        await this.db
          .update(linkedFiles)
          .set({ path: moved })
          .where(and(eq(linkedFiles.projectId, projectId), eq(linkedFiles.path, row.path)))
      }
    }
  }

  /** A file or folder was deleted: forget the links in it. */
  async forget(projectId: string, removed: string): Promise<void> {
    const rows = await this.db.select().from(linkedFiles).where(eq(linkedFiles.projectId, projectId))
    for (const row of rows) {
      if (row.path === removed || row.path.startsWith(`${removed}/`)) {
        await this.db.delete(linkedFiles).where(and(eq(linkedFiles.projectId, projectId), eq(linkedFiles.path, row.path)))
      }
    }
  }

  private async fetchSource(userId: string, source: LinkedFileSource, buildId?: string, knownProject?: ProjectMeta): Promise<{ data: Buffer; sourceProjectName: string | null; version: string | null }> {
    if (source.kind === 'url') return { data: (await this.fetchUrl(source.url)).data, sourceProjectName: null, version: String(Date.now()) }
    // The person needs to be able to read the source project (non-members get 404).
    const project = knownProject ?? (await this.projects.requireAccess(source.projectId, userId, 'viewer')).project
    if (source.kind === 'project_file') {
      const from = cleanPath(source.path)
      await this.collab.flushProject(project.id)
      const version = await this.store.fileVersion?.(project.id, from).catch(() => null) ?? null
      const data = await this.store.readFile(project.id, from)
      if (data.length > MAX_LINKED_BYTES) throw new BadRequestError('The file is larger than 50 MB')
      return { data, sourceProjectName: project.name, version }
    }
    if (!buildId) {
      const build = await this.compile(project.id, userId)
      if (!build.outputFiles.includes(OUTPUT.pdf)) throw new BadRequestError(`“${project.name}” did not produce a PDF`)
      buildId = build.buildId
      if (build.status === 'success') this.notePdf(project.id, project.rootFile, buildId)
    }
    const data = await fs.readFile(path.join(this.outputsDir, project.id, buildId, OUTPUT.pdf))
    return { data, sourceProjectName: project.name, version: buildId }
  }

  private async notify(projectId: string, userId: string): Promise<void> {
    await this.projects.touch(projectId)
    await this.collab.treeChanged(projectId)
    this.history.noteChange(projectId, userId)
  }

  private async userName(userId: string): Promise<string | null> {
    const [row] = await this.db.select({ name: user.name }).from(user).where(eq(user.id, userId))
    return row?.name ?? null
  }
}

function toLinkedFile(row: Row, linkedBy: string | null): LinkedFile {
  return {
    path: row.path,
    kind: row.kind,
    url: row.url,
    sourceProjectId: row.sourceProjectId,
    sourceProjectName: row.sourceProjectName,
    sourcePath: row.sourcePath,
    linkedBy,
    updatedAt: row.updatedAt.toISOString(),
  }
}
