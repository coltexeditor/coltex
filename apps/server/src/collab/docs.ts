import { and, eq, inArray, isNotNull, like, or, sql } from 'drizzle-orm'
import { customAlphabet } from 'nanoid'
import type { Db } from '../db/client.ts'
import { linkedFiles, projectDocs, referenceLinks } from '../db/schema.ts'

const newDocId = customAlphabet('0123456789abcdefghijklmnopqrstuvwxyz', 16)

/** Escape LIKE wildcards in a path used as a prefix pattern. */
const likePrefix = (p: string) => `${p.replace(/[\\%_]/g, c => `\\${c}`)}/%`

/** Stable ids for collaboratively edited text files, plus their persisted Yjs state. */
export class DocService {
  private readonly db: Db

  constructor(db: Db) {
    this.db = db
  }

  async findId(projectId: string, path: string): Promise<string | undefined> {
    const [row] = await this.db.select({ id: projectDocs.id }).from(projectDocs)
      .where(and(eq(projectDocs.projectId, projectId), eq(projectDocs.path, path)))
    return row?.id
  }

  async resolve(projectId: string, path: string): Promise<string> {
    // Reopening a file should not create a new row version (or rewrite
    // the path index). Keep the upsert for concurrent first opens.
    const existing = await this.findId(projectId, path)
    if (existing) return existing
    const [row] = await this.db
      .insert(projectDocs)
      .values({ id: newDocId(), projectId, path })
      .onConflictDoUpdate({ target: [projectDocs.projectId, projectDocs.path], set: { path } })
      .returning({ id: projectDocs.id })
    return row!.id
  }

  /** Resolve the current location without loading the entire encoded Yjs state. */
  async location(docId: string) {
    const [row] = await this.db.select({ projectId: projectDocs.projectId, path: projectDocs.path })
      .from(projectDocs).where(eq(projectDocs.id, docId))
    return row
  }

  async get(docId: string) {
    const [row] = await this.db.select().from(projectDocs).where(eq(projectDocs.id, docId))
    return row
  }

  /** Persisted Yjs states for a batch of document ids, without loading metadata or disk files. */
  async states(ids: readonly string[]): Promise<Map<string, Uint8Array | null>> {
    const out = new Map<string, Uint8Array | null>()
    if (!ids.length) return out
    const rows = await this.db
      .select({ id: projectDocs.id, state: projectDocs.state })
      .from(projectDocs)
      .where(inArray(projectDocs.id, [...ids]))
    for (const row of rows) out.set(row.id, row.state)
    return out
  }

  /** Lightweight digest and byte size of persisted states, computed by Postgres without sending their bytes. */
  async stateSummary(ids: readonly string[]): Promise<Map<string, { hash: string; size: number }>> {
    const out = new Map<string, { hash: string; size: number }>()
    if (!ids.length) return out
    const rows = await this.db
      .select({
        id: projectDocs.id,
        hash: sql<string>`encode(sha256(${projectDocs.state}), 'hex')`,
        size: sql<number>`octet_length(${projectDocs.state})`,
      })
      .from(projectDocs)
      .where(and(inArray(projectDocs.id, [...ids]), isNotNull(projectDocs.state)))
    for (const row of rows) out.set(row.id, { hash: row.hash, size: Number(row.size) })
    return out
  }

  /** Fetch persisted states together with the digest of the exact bytes returned. */
  async statesWithHashes(ids: readonly string[]): Promise<Map<string, { state: Uint8Array; hash: string }>> {
    const out = new Map<string, { state: Uint8Array; hash: string }>()
    if (!ids.length) return out
    const rows = await this.db
      .select({
        id: projectDocs.id,
        state: projectDocs.state,
        hash: sql<string>`encode(sha256(${projectDocs.state}), 'hex')`,
      })
      .from(projectDocs)
      .where(and(inArray(projectDocs.id, [...ids]), isNotNull(projectDocs.state)))
    for (const row of rows) {
      if (row.state) out.set(row.id, { state: row.state, hash: row.hash })
    }
    return out
  }

  async list(projectId: string): Promise<{ id: string; path: string }[]> {
    return this.db
      .select({ id: projectDocs.id, path: projectDocs.path })
      .from(projectDocs)
      .where(eq(projectDocs.projectId, projectId))
  }

  async saveState(docId: string, state: Uint8Array): Promise<void> {
    await this.db.update(projectDocs).set({ state }).where(eq(projectDocs.id, docId))
  }

  /** Keep ids attached to their files when a file or folder is moved/renamed. */
  async move(projectId: string, from: string, to: string): Promise<void> {
    await this.db
      .update(projectDocs)
      // char_length, not JS length: Postgres counts code points, JS counts UTF-16 units.
      .set({ path: sql`${to} || substr(${projectDocs.path}, char_length(${from}) + 1)` })
      .where(
        and(
          eq(projectDocs.projectId, projectId),
          or(eq(projectDocs.path, from), like(projectDocs.path, likePrefix(from))),
        ),
      )
  }

  /** Finish a bulk mutation in one transaction, including file associations. */
  removeFiles(projectId: string, paths: string[]): Promise<string[]> {
    return this.db.transaction(async tx => {
      const ids: string[] = []
      for (let i = 0; i < paths.length; i += 1000) {
        const batch = paths.slice(i, i + 1000)
        for (const table of [linkedFiles, referenceLinks]) {
          await tx.delete(table).where(and(eq(table.projectId, projectId), inArray(table.path, batch)))
        }
        const rows = await tx.delete(projectDocs).where(and(eq(projectDocs.projectId, projectId),
          inArray(projectDocs.path, batch))).returning({ id: projectDocs.id })
        for (const row of rows) ids.push(row.id)
      }
      return ids
    })
  }

  /** Forget docs for a deleted file or folder; returns the removed ids. */
  async remove(projectId: string, path: string): Promise<string[]> {
    // A new bibliography at the same path must never inherit credentials.
    await this.db.delete(referenceLinks).where(and(eq(referenceLinks.projectId, projectId),
      or(eq(referenceLinks.path, path), like(referenceLinks.path, likePrefix(path)))))
    const rows = await this.db
      .delete(projectDocs)
      .where(
        and(
          eq(projectDocs.projectId, projectId),
          or(eq(projectDocs.path, path), like(projectDocs.path, likePrefix(path))),
        ),
      )
      .returning({ id: projectDocs.id })
    return rows.map(r => r.id)
  }
}
