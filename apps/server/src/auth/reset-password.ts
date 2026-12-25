import { and, eq } from 'drizzle-orm'
import type { Db } from '../db/client.ts'
import { account, gitTokens, session } from '../db/schema.ts'

/** Both administrator reset paths replace the password and revoke access atomically. */
export async function resetAccountPassword(db: Db, userId: string, hashed: string) {
  await db.transaction(async tx => {
    const updated = await tx
      .update(account)
      .set({ password: hashed, updatedAt: new Date() })
      .where(and(eq(account.userId, userId), eq(account.providerId, 'credential')))
      .returning({ id: account.id })
    // Not expected (every account here signs in with a password), but then it can from now on.
    if (!updated.length) await tx.insert(account).values({ id: crypto.randomUUID(), accountId: userId, providerId: 'credential', userId, password: hashed })
    await tx.delete(session).where(eq(session.userId, userId))
    await tx.delete(gitTokens).where(eq(gitTokens.userId, userId))
  })
}
