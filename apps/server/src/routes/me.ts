import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { avatarPng } from '../avatar.ts'
import { and, asc, count, eq, isNotNull, or } from 'drizzle-orm'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { AVATAR_SIZE, LearnedWord, LearnedWords, LearnedWordsImport, LearnedWordsImported, AvatarHues, InterfaceLocale, ThemeChoice, UserPreferences, UserPreferencesPatch } from '@coltex/shared'
import { requireUser } from '../auth/fastify.ts'
import { learnedWords, userPreferences } from '../db/schema.ts'
import type { Deps } from '../deps.ts'
import { BadRequestError, NotFoundError } from '../errors.ts'

/** Generous for a personal dictionary; it is sent to the browser whenever the editor opens. */
const MAX_LEARNED_WORDS = 10_000

/** The signed-in user's own settings: interface preferences and the spelling dictionary. */
export const meRoutes: FastifyPluginAsyncZod<Deps> = async (app, { db }) => {
  const preferences = async (userId: string): Promise<UserPreferences> => {
    const [row] = await db.select({ theme: userPreferences.theme, locale: userPreferences.locale, avatarHue: userPreferences.avatarHue }).from(userPreferences).where(eq(userPreferences.userId, userId))
    const theme = ThemeChoice.safeParse(row?.theme)
    const locale = InterfaceLocale.safeParse(row?.locale)
    return { theme: theme.success ? theme.data : null, locale: locale.success ? locale.data : null, avatarHue: row?.avatarHue ?? null }
  }

  app.get('/me/preferences', { schema: { response: { 200: UserPreferences } } }, async req => preferences(requireUser(req).id))

  app.put('/me/preferences', { schema: { body: UserPreferencesPatch, response: { 200: UserPreferences } } }, async req => {
    const userId = requireUser(req).id
    const set = Object.fromEntries(Object.entries(req.body).filter(([, v]) => v !== undefined))
    if (Object.keys(set).length) {
      await db
        .insert(userPreferences)
        .values({ userId, ...set })
        .onConflictDoUpdate({ target: userPreferences.userId, set: { ...set, updatedAt: new Date() } })
    }
    return preferences(userId)
  })

  // The directory stays small even with photos. Browsers fetch visible images by version.
  app.get('/users/avatars', async req => {
    requireUser(req)
    return db.select({ id: userPreferences.userId, hue: userPreferences.avatarHue, photo: userPreferences.avatarId })
      .from(userPreferences).where(or(isNotNull(userPreferences.avatarHue), isNotNull(userPreferences.avatarId)))
  })

  const bytes = AVATAR_SIZE ** 2 * 4
  const photo = z.object({ pixels: z.string().length(4 * Math.ceil(bytes / 3)).nullable() })
  app.put('/me/avatar', { schema: { body: photo }, bodyLimit: 100_000 }, async req => {
    const userId = requireUser(req).id
    const pixels = req.body.pixels === null ? null : Buffer.from(req.body.pixels, 'base64')
    if (pixels && pixels.length !== bytes) throw new BadRequestError('Invalid image')
    const set = pixels ? { avatarId: randomUUID(), avatar: await avatarPng(pixels) } : { avatarId: null, avatar: null }
    await db.insert(userPreferences).values({ userId, ...set })
      .onConflictDoUpdate({ target: userPreferences.userId, set: { ...set, updatedAt: new Date() } })
    return { photo: set.avatarId }
  })

  app.get('/users/:id/avatars/:version', {
    schema: { params: z.object({ id: z.string(), version: z.uuid() }) },
  }, async (req, reply) => {
    requireUser(req)
    const [row] = await db.select({ data: userPreferences.avatar }).from(userPreferences)
      .where(and(eq(userPreferences.userId, req.params.id), eq(userPreferences.avatarId, req.params.version)))
    if (!row?.data) throw new NotFoundError('File not found')
    return reply.type('image/png').header('cache-control', 'private, max-age=300').send(Buffer.from(row.data))
  })

  // Everyone's chosen avatar colour, for drawing anyone's avatar and cursor (ids and hues only).
  app.get('/users/avatar-hues', { schema: { response: { 200: AvatarHues } } }, async req => {
    requireUser(req)
    const rows = await db
      .select({ userId: userPreferences.userId, hue: userPreferences.avatarHue })
      .from(userPreferences)
      .where(isNotNull(userPreferences.avatarHue))
    return Object.fromEntries(rows.map(r => [r.userId, r.hue!]))
  })

  app.get('/me/dictionary', { schema: { response: { 200: LearnedWords } } }, async req => {
    const rows = await db
      .select({ word: learnedWords.word })
      .from(learnedWords)
      .where(eq(learnedWords.userId, requireUser(req).id))
      .orderBy(asc(learnedWords.word))
    return { words: rows.map(r => r.word) }
  })

  app.post('/me/dictionary', { schema: { body: LearnedWord } }, async (req, reply) => {
    const userId = requireUser(req).id
    const [{ n }] = await db.select({ n: count() }).from(learnedWords).where(eq(learnedWords.userId, userId))
    if (n >= MAX_LEARNED_WORDS) throw new BadRequestError('Your dictionary is full')
    await db.insert(learnedWords).values({ userId, word: req.body.word }).onConflictDoNothing()
    return reply.code(204).send()
  })

  app.post('/me/dictionary/import', { schema: { body: LearnedWordsImport, response: { 200: LearnedWordsImported } } }, async req => {
    const userId = requireUser(req).id
    const ok = req.body.words.map(w => w.trim()).filter(w => LearnedWord.safeParse({ word: w }).success)
    const valid = new Set(ok)
    const existing = new Set(
      (await db.select({ word: learnedWords.word }).from(learnedWords).where(eq(learnedWords.userId, userId))).map(r => r.word),
    )
    const fresh = [...valid].filter(w => !existing.has(w))
    if (existing.size + fresh.length > MAX_LEARNED_WORDS) throw new BadRequestError('Your dictionary is full')
    if (fresh.length) await db.insert(learnedWords).values(fresh.map(word => ({ userId, word }))).onConflictDoNothing()
    return { added: fresh.length, skipped: req.body.words.length - ok.length }
  })

  app.delete('/me/dictionary/all', async (req, reply) => {
    await db.delete(learnedWords).where(eq(learnedWords.userId, requireUser(req).id))
    return reply.code(204).send()
  })

  app.delete('/me/dictionary', { schema: { body: LearnedWord } }, async (req, reply) => {
    await db
      .delete(learnedWords)
      .where(and(eq(learnedWords.userId, requireUser(req).id), eq(learnedWords.word, req.body.word)))
    return reply.code(204).send()
  })
}
