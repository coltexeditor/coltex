import { isUtf8 } from 'node:buffer'
import { createHash } from 'node:crypto'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { z } from 'zod'
import { eachLimit, METADATA_BATCH_BYTES, METADATA_BATCH_FILES, METADATA_SOURCE, ProjectId, ProjectSources, ReplaceBody, ReplaceResult, SourcesQuery } from '@coltex/shared'
import { TEXT_KEY } from '../collab/server.ts'
import { verifyWriter } from '../auth/live.ts'
import { requireUser } from '../auth/fastify.ts'
import type { Deps } from '../deps.ts'
import { BadRequestError, NotFoundError, UnauthorizedError } from '../errors.ts'
import { cleanPath, isTextPath } from '../storage/paths.ts'

const IdParams = z.object({ id: ProjectId })
/** Files the word count reads; anything larger is not a hand-written source. */
const SOURCE_FILE = /\.(tex|ltx)$/i
/** What the project search looks through. */
const SEARCHABLE_FILE = /\.(tex|ltx|bib|sty|cls|bst|bbx|cbx|dtx|ins|txt|md|cfg|def)$/i
const MAX_SOURCE_BYTES = 5 * 1024 * 1024

/** A cheap metadata fingerprint: changed paths, sizes, mtimes or storage versions invalidate cached search text. */
function sourcesVersion(include: 'tex' | 'text', files: { path: string; size: number; modifiedAt?: number; version?: string }[]): string | undefined {
  const hash = createHash('sha256')
  hash.update(include).update('\0')
  for (const f of files) {
    if (!f.version) return undefined
    hash.update(f.path).update('\0')
      .update(String(f.size)).update('\0')
      .update(String(f.modifiedAt ?? '')).update('\0')
      .update(f.version ?? '').update('\n')
  }
  return hash.digest('base64url')
}

// A whole-word or regex match can become invalid even when the matched slice is unchanged.
function searchRevision(text: string, version?: string): string {
  return createHash('sha256').update(version ?? '').update('\0').update(text).digest('base64url')
}

const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
}

function contentType(p: string): string {
  if (isTextPath(p)) return 'text/plain; charset=utf-8'
  return IMAGE_TYPES[p.slice(p.lastIndexOf('.') + 1).toLowerCase()] ?? 'application/octet-stream'
}
const PathParams = IdParams.extend({ '*': z.string().min(1) })

export const fileRoutes: FastifyPluginAsyncZod<Deps> = async (app, { projects, store, collab, history, references, linkedFiles }) => {
  app.get('/projects/:id/files/*', { schema: { params: PathParams } }, async (req, reply) => {
    await projects.requireAccess(req.params.id, requireUser(req).id, 'viewer')
    const p = cleanPath(req.params['*'])
    const content = await store.readFile(req.params.id, p)
    return (
      reply
        .type(contentType(p))
        .header('cache-control', 'no-store')
        // Project files are user content: never let one (e.g. an SVG) run script on our origin.
        .header('content-security-policy', "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'")
        .header('x-content-type-options', 'nosniff')
        .send(content)
    )
  })

  // Body is the raw file content (text/plain or application/octet-stream).
  // `?create=true` refuses to overwrite an existing file (409).
  app.put(
    '/projects/:id/files/*',
    { schema: { params: PathParams, querystring: z.object({ create: z.stringbool().default(false) }) } },
    async (req, reply) => {
      await projects.requireAccess(req.params.id, requireUser(req).id, 'editor')
      const body = req.body
      if (typeof body !== 'string' && !Buffer.isBuffer(body)) {
        throw new BadRequestError('Expected text/plain or application/octet-stream body')
      }
      const { id } = req.params
      const path = cleanPath(req.params['*'])
      await collab.mutate(id, async () => {
        await verifyWriter(projects, id, requireUser(req).id)
        if (isTextPath(path) && Buffer.isBuffer(body) && !isUtf8(body)) {
          // Uploading a new legacy source is safe. A replacement may have
          // an open UTF-8 document that cannot represent the original bytes.
          await store.writeFile(id, path, body, { createOnly: true })
          return
        }
        await store.writeFile(id, path, body, { createOnly: req.query.create })
        // Someone may have this file open: carry the new content into the live document.
        await collab.afterWrite(id, path, body)
      })
      await projects.touch(id)
      await collab.treeChanged(id)
      history.noteChange(id, requireUser(req).id)
      return reply.code(204).send()
    },
  )

  // Same persisted text as GET /files/*, without a flush or tree walk for every batch.
  app.post('/projects/:id/sources/batch', {
    schema: {
      params: IdParams,
      body: z.object({ paths: z.array(z.string().min(1)).min(1).max(METADATA_BATCH_FILES) }),
      response: { 200: ProjectSources },
    },
  }, async (req, reply) => {
    const { id } = req.params
    await projects.requireAccess(id, requireUser(req).id, 'viewer')
    const paths = [...new Set(req.body.paths.map(cleanPath))]
    if (paths.some(path => !METADATA_SOURCE.test(path))) throw new BadRequestError('Expected LaTeX or bibliography sources')
    const skippedEncoding: string[] = []
    const files: ProjectSources['files'] = []
    let remaining = METADATA_BATCH_BYTES
    await eachLimit(paths, 3, async (path, index) => {
      if (reply.raw.destroyed || remaining <= 0) return
      try {
        const bytes = await store.readFile(id, path)
        // Sizes can change after the client has grouped the files.
        if (bytes.length > remaining) return
        remaining -= bytes.length
        if (!isUtf8(bytes)) { skippedEncoding.push(path); return }
        files[index] = { path, content: bytes.toString('utf8') }
      } catch (err) {
        if (!(err instanceof NotFoundError)) throw err
      }
    })
    reply.header('cache-control', 'no-store')
    return { files: files.filter(Boolean), skippedEncoding: skippedEncoding.length ? skippedEncoding.sort() : undefined }
  })

  // The LaTeX sources as collaborators see them right now, for the word count
  // (which parses them in the browser and follows \input/\include itself).
  app.get('/projects/:id/sources', { schema: { params: IdParams, querystring: SourcesQuery, response: { 200: ProjectSources } } }, async (req, reply) => {
    const { id } = req.params
    await projects.requireAccess(id, requireUser(req).id, 'viewer')
    await collab.flushProject(id)
    const { files } = await store.listTree(id)
    const pattern = req.query.include === 'text' ? SEARCHABLE_FILE : SOURCE_FILE
    const wanted = files.filter(f => !f.binary && pattern.test(f.path) && f.size <= MAX_SOURCE_BYTES)
    const version = sourcesVersion(req.query.include, wanted)
    reply.header('cache-control', 'no-store')
    if (version && req.query.version === version) return { files: [], version, notModified: true }
    const skippedEncoding: string[] = []
    const sources: ProjectSources['files'] = []
    await eachLimit(wanted, 6, async (file, index) => {
      if (reply.raw.destroyed) return
      const bytes = await store.readFile(id, file.path)
      if (!isUtf8(bytes)) { skippedEncoding.push(file.path); return }
      const content = bytes.toString('utf8')
      const revision = req.query.include === 'text' ? searchRevision(content, file.version) : undefined
      sources[index] = { path: file.path, content, revision }
    })
    return { files: sources.filter(Boolean), version, skippedEncoding: skippedEncoding.length ? skippedEncoding.sort() : undefined }
  })

  // Project-wide replace. The edits go into each file's live document (so open
  // editors follow), and a file is left alone if its text changed since the
  // search: nothing is replaced on a guess.
  app.post(
    '/projects/:id/replace',
    { schema: { params: IdParams, body: ReplaceBody, response: { 200: ReplaceResult } } },
    async req => {
      const { id } = req.params
      const user = requireUser(req)
      await projects.requireAccess(id, user.id, 'editor')
      if (!req.sessionId) throw new UnauthorizedError()
      // A bulk change: keep the state before it as a version of its own.
      await history.checkpoint(id)
      const { files } = await store.listTree(id)
      const existing = new Map(files.filter(f => !f.binary).map(f => [f.path, f.version]))
      let replaced = 0
      const skipped: string[] = []
      for (const file of req.body.files) {
        const path = cleanPath(file.path)
        if (!existing.has(path) || !isTextPath(path)) {
          skipped.push(path)
          continue
        }
        // A legacy source can also replace a search hit before the user confirms.
        if (!isUtf8(await store.readFile(id, path))) {
          skipped.push(path)
          continue
        }
        const docId = await collab.resolveDoc(id, path)
        const edits = [...file.edits].sort((a, b) => b.from - a.from)
        const done = await collab.editDoc(id, docId, { userId: user.id, sessionId: req.sessionId, minRole: 'editor' }, doc => {
          const ytext = doc.getText(TEXT_KEY)
          const text = ytext.toString()
          if (file.revision !== undefined && searchRevision(text, existing.get(path)) !== file.revision) return 0
          for (let i = 0; i < edits.length; i++) {
            const e = edits[i]!
            const overlaps = i > 0 && e.to > edits[i - 1]!.from
            if (e.to < e.from || e.to > text.length || overlaps || text.slice(e.from, e.to) !== e.expected) return 0
          }
          // From the end, so earlier offsets stay valid.
          for (const e of edits) {
            if (e.to > e.from) ytext.delete(e.from, e.to - e.from)
            if (e.insert) ytext.insert(e.from, e.insert)
          }
          return edits.length
        })
        if (done) replaced += done
        else skipped.push(path)
      }
      if (replaced) {
        history.noteChange(id, user.id)
        await projects.touch(id)
      }
      return { replaced, skipped }
    },
  )

  // Stable document id for a text file, used to join its collaborative session.
  app.get(
    '/projects/:id/docs/resolve',
    {
      schema: {
        params: IdParams,
        querystring: z.object({ path: z.string().min(1) }),
        response: { 200: z.object({ docId: z.string() }) },
      },
    },
    async req => {
      await projects.requireAccess(req.params.id, requireUser(req).id, 'viewer')
      const path = cleanPath(req.query.path)
      if (!isTextPath(path)) throw new BadRequestError(`${path} is not a text file`)
      await store.checkFile(req.params.id, path) // The collaboration loader checks encoding before any edit.
      return { docId: await collab.resolveDoc(req.params.id, path) }
    },
  )

  app.delete('/projects/:id/files/*', { schema: { params: PathParams } }, async (req, reply) => {
    await projects.requireAccess(req.params.id, requireUser(req).id, 'editor')
    const { id } = req.params
    const path = cleanPath(req.params['*'])
    await collab.removeFile(id, path, async () => {
      await verifyWriter(projects, id, requireUser(req).id)
      await store.deleteFile(id, path)
      await linkedFiles.forget(id, path)
      await collab.afterDelete(id, path)
    })
    await projects.touch(id)
    history.noteChange(id, requireUser(req).id)
    return reply.code(204).send()
  })

  app.post(
    '/projects/:id/folders',
    { schema: { params: IdParams, body: z.object({ path: z.string().min(1) }) } },
    async (req, reply) => {
      await projects.requireAccess(req.params.id, requireUser(req).id, 'editor')
      const path = cleanPath(req.body.path)
      await collab.mutate(req.params.id, async () => {
        await verifyWriter(projects, req.params.id, requireUser(req).id)
        await store.createFolder(req.params.id, path)
      })
      await projects.touch(req.params.id)
      await collab.treeChanged(req.params.id)
      return reply.code(201).send({ path })
    },
  )

  app.delete('/projects/:id/folders/*', { schema: { params: PathParams } }, async (req, reply) => {
    await projects.requireAccess(req.params.id, requireUser(req).id, 'editor')
    const { id } = req.params
    const path = cleanPath(req.params['*'])
    await collab.mutate(id, async () => {
      await verifyWriter(projects, id, requireUser(req).id)
      await store.deleteFolder(id, path)
      await linkedFiles.forget(id, path)
      await collab.afterDelete(id, path)
    })
    await projects.touch(id)
    history.noteChange(id, requireUser(req).id)
    return reply.code(204).send()
  })

  // Move or rename a file or folder. Never overwrites an existing entry.
  app.post(
    '/projects/:id/move',
    { schema: { params: IdParams, body: z.object({ from: z.string().min(1), to: z.string().min(1) }) } },
    async (req, reply) => {
      await projects.requireAccess(req.params.id, requireUser(req).id, 'editor')
      const from = cleanPath(req.body.from)
      const to = cleanPath(req.body.to)
      await collab.mutate(req.params.id, async () => {
        await verifyWriter(projects, req.params.id, requireUser(req).id)
        await store.move(req.params.id, from, to)
        await projects.followMove(req.params.id, from, to)
        await references.followMove(req.params.id, from, to)
        await linkedFiles.followMove(req.params.id, from, to)
        await collab.afterMove(req.params.id, from, to)
      })
      history.noteChange(req.params.id, requireUser(req).id)
      return reply.code(204).send()
    },
  )
}
