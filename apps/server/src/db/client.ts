import path from 'node:path'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import pg from 'pg'
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import * as schema from './schema.ts'

export type Db = NodePgDatabase<typeof schema> & { $client: pg.Pool }

export function createDb(url: string): Db {
  const pool = new pg.Pool({ connectionString: url, max: 10 })
  // pg removes the failed idle connection. A later checkout creates a fresh one.
  pool.on('error', err => console.error('Database connection closed:', err.message))
  return drizzle(pool, { schema }) as Db
}

const MIGRATIONS_DIR = path.resolve(import.meta.dirname, '../../drizzle')

export async function runMigrations(db: Db): Promise<void> {
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR })
}

// Drizzle normally uses just the last timestamp. For a managed upgrade,
// reject divergent histories and targets older than the installed schema.
export async function pendingMigrations(db: Db): Promise<number> {
  const files = readMigrationFiles({ migrationsFolder: MIGRATIONS_DIR })
  const { rows } = await db.$client.query('select hash, created_at from drizzle.__drizzle_migrations order by id')
  for (const [i, row] of rows.entries()) {
    if (row.hash !== files[i]?.hash || Number(row.created_at) !== files[i]?.folderMillis) {
      throw new Error('Incompatible migration history')
    }
  }
  return files.length - rows.length
}

// An ALTER DATABASE setting survives process and host restarts. Read the
// catalog directly as a connection's own settings are fixed at login.
export async function upgradeGuard(db: Db): Promise<string | undefined> {
  const { rows } = await db.$client.query(`select split_part(item, '=', 2) as token
    from pg_db_role_setting cross join lateral unnest(setconfig) as opts(item)
    where setdatabase = (select oid from pg_database where datname = current_database())
    and setrole = 0 and split_part(item, '=', 1) = 'coltex.upgrade_guard'`)
  return rows[0]?.token
}
