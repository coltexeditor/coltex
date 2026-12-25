import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { z } from 'zod'
import {
  AddMemberBody,
  CopyProjectBody,
  eachLimit,
  CreateProjectBody,
  ProjectId,
  ProjectMember,
  ProjectMeta,
  ProjectRole,
  ProjectSummary,
  ProjectTree,
  UpdateProjectBody,
} from '@coltex/shared'
import { verifyWriter } from '../auth/live.ts'
import { requireUser, sendWebResponse } from '../auth/fastify.ts'
import type { Deps } from '../deps.ts'

const IdParams = z.object({ id: ProjectId })
const COPY_READ_CONCURRENCY = 8

export const projectRoutes: FastifyPluginAsyncZod<Deps> = async (app, { projects, store, collab, history, notifications, templates, groups }) => {
  app.get('/projects', { schema: { response: { 200: z.array(ProjectSummary) } } }, req =>
    projects.listForUser(requireUser(req).id),
  )

  app.post('/projects', { schema: { body: CreateProjectBody, response: { 201: ProjectMeta } } }, async (req, reply) => {
    const user = requireUser(req)
    const content = await templates.contents(req.body.template, user)
    let project = await projects.create(user.id, req.body.name, req.body.engine ?? content.engine, content)
    if (content.spellCheckLanguage !== undefined) {
      project = await projects.update(project.id, { spellCheckLanguage: content.spellCheckLanguage as ProjectMeta['spellCheckLanguage'] })
    }
    await history.record(project.id, 'create', [user.id])
    return reply.code(201).send(project)
  })

  app.get(
    '/projects/:id',
    {
      schema: {
        params: IdParams,
        response: {
          200: ProjectTree.extend({
            project: ProjectMeta,
            role: ProjectRole,
            /** Collaborative document ids by path, so open editors can follow renames. */
            docs: z.array(z.object({ id: z.string(), path: z.string() })),
          }),
        },
      },
    },
    async req => {
      const { project, role } = await projects.requireAccess(req.params.id, requireUser(req).id, 'viewer')
      const [tree, docs] = await Promise.all([store.listTree(project.id), collab.listDocs(project.id)])
      return { project, role, ...tree, docs }
    },
  )

  // Like Overleaf's "Make a copy": anyone who can read a project may copy it.
  // The copy has the files and settings only; members, history and comments stay behind.
  app.post(
    '/projects/:id/copy',
    { schema: { params: IdParams, body: CopyProjectBody, response: { 201: ProjectMeta } } },
    async (req, reply) => {
      const user = requireUser(req)
      const { project } = await projects.requireAccess(req.params.id, user.id, 'viewer')
      await collab.flushProject(project.id)
      const tree = await store.listTree(project.id)
      const buffers = new Array<Buffer>(tree.files.length)
      await eachLimit(tree.files, COPY_READ_CONCURRENCY, async (f, index) => {
        buffers[index] = await store.readFile(project.id, f.path)
      })
      const files = new Map(tree.files.map((f, index) => [f.path, buffers[index]!]))
      const copy = await projects.create(user.id, req.body.name, project.engine, {
        files,
        folders: tree.folders,
        rootFile: project.rootFile,
      })
      const result = await projects.update(copy.id, { autoRoot: project.autoRoot, spellCheckLanguage: project.spellCheckLanguage })
      await history.record(copy.id, 'copy', [user.id])
      return reply.code(201).send(result)
    },
  )

  app.patch('/projects/:id', { schema: { params: IdParams, body: UpdateProjectBody, response: { 200: ProjectMeta } } }, async req => {
    await projects.requireAccess(req.params.id, requireUser(req).id, 'editor')
    // Older clients set a fixed main document by sending just the path.
    const patch = req.body.rootFile && req.body.autoRoot === undefined ? { ...req.body, autoRoot: false } : req.body
    const project = await projects.update(req.params.id, patch)
    // Open editors refetch the project, so everyone gets the new main file, engine or spell-check language.
    await collab.treeChanged(project.id)
    return project
  })

  app.delete('/projects/:id', { schema: { params: IdParams } }, async (req, reply) => {
    await projects.requireAccess(req.params.id, requireUser(req).id, 'owner')
    await collab.removeProject(req.params.id, async () => {
      await verifyWriter(projects, req.params.id, requireUser(req).id, 'owner')
      await projects.delete(req.params.id)
    })
    return reply.code(204).send()
  })

  // ---- Members ----

  app.get('/projects/:id/members', { schema: { params: IdParams, response: { 200: z.array(ProjectMember) } } }, async req => {
    await projects.requireAccess(req.params.id, requireUser(req).id, 'viewer')
    return projects.listMembers(req.params.id)
  })

  app.post(
    '/projects/:id/members',
    { schema: { params: IdParams, body: AddMemberBody, response: { 201: ProjectMember } } },
    async (req, reply) => {
      const me = requireUser(req)
      await projects.requireAccess(req.params.id, me.id, 'owner')
      const member = await projects.addMember(req.params.id, req.body.email, req.body.role)
      collab.closeUser(req.params.id, member.userId)
      await notifications.membership(req.params.id, me.id, member.userId, { kind: 'added', role: member.role })
      return reply.code(201).send(member)
    },
  )

  const MemberParams = IdParams.extend({ userId: z.string().min(1) })

  app.patch(
    '/projects/:id/members/:userId',
    { schema: { params: MemberParams, body: z.object({ role: ProjectRole.exclude(['owner']) }) } },
    async (req, reply) => {
      await projects.requireAccess(req.params.id, requireUser(req).id, 'owner')
      await projects.setMemberRole(req.params.id, req.params.userId, req.body.role)
      // Open connections carry the old role (e.g. write access): make them reconnect.
      collab.closeUser(req.params.id, req.params.userId)
      return reply.code(204).send()
    },
  )

  app.delete('/projects/:id/members/:userId', { schema: { params: MemberParams } }, async (req, reply) => {
    const me = requireUser(req)
    // Owners can remove anyone; members can remove themselves (leave the project).
    await projects.requireAccess(req.params.id, me.id, req.params.userId === me.id ? 'viewer' : 'owner')
    await projects.removeMember(req.params.id, req.params.userId)
    collab.closeUser(req.params.id, req.params.userId)
    await notifications.forgetProject(req.params.id, req.params.userId)
    // Someone also in a group the project is shared with keeps it through the group.
    await groups.sync([[req.params.id, req.params.userId]], me.id)
    return reply.code(204).send()
  })

  app.post(
    '/projects/:id/transfer',
    { schema: { params: IdParams, body: z.object({ userId: z.string().min(1) }) } },
    async (req, reply) => {
      const me = requireUser(req)
      await projects.requireAccess(req.params.id, me.id, 'owner')
      await projects.transferOwnership(req.params.id, me.id, req.body.userId)
      collab.closeUser(req.params.id, me.id)
      collab.closeUser(req.params.id, req.body.userId)
      await notifications.membership(req.params.id, me.id, req.body.userId, { kind: 'owner' })
      return reply.code(204).send()
    },
  )
}
