// One-shot checks run in the target server image with a read-only data mount.
// Do not import index.ts, start workers, replay edits or run the HTTP server.
import fs from 'node:fs/promises'
import path from 'node:path'
import { config } from './config.ts'
import { createDb, pendingMigrations, runMigrations } from './db/client.ts'
import { createStore } from './storage/index.ts'

const [action, name, oid, cluster] = process.argv.slice(2)
const migrate = action === 'migrate'
if (migrate ? !/^coltex_stage_[a-f0-9]{16}$/.test(name) :
  !['plan', 'verify'].includes(action) || name !== 'coltex') throw new Error('Invalid upgrade target')
const url = new URL(config.databaseUrl)
url.pathname = '/' + name
const db = createDb(url.toString())

async function counts() {
  const result = await db.$client.query(`select
    (select count(*) from "user") as users,
    (select count(*) from projects) as projects,
    (select count(*) from project_members) as members,
    (select count(*) from project_docs) as documents`)
  return JSON.stringify(result.rows[0])
}

async function check() {
  const { rows: [target] } = await db.$client.query(`select datname, oid::text,
    (select system_identifier::text from pg_control_system()) as cluster
    from pg_database where datname = current_database()`)
  if (target.datname !== name || target.oid !== oid || target.cluster !== cluster) {
    throw new Error('Database identity changed')
  }
  await fs.access(path.join(config.dataDir, '.restore-in-progress')).then(
    () => { throw new Error('Incomplete restore') },
    err => { if (err.code !== 'ENOENT') throw err },
  )
  const pending = await pendingMigrations(db)
  if (action === 'plan') {
    console.log(pending)
    return
  }
  const files = await fs.readdir(path.join(config.dataDir, 'pending-saves')).catch(err => {
    if (err.code === 'ENOENT') return []
    throw err
  })
  if (files.some(file => file.endsWith('.pending') || file.endsWith('.tmp'))) {
    throw new Error('Unfinished collaboration saves')
  }
  if (migrate) {
    const before = await counts()
    await runMigrations(db)
    if (before !== await counts()) throw new Error('Unexpected data change')
  }
  if (await pendingMigrations(db)) throw new Error('Incomplete migrations')
  const store = await createStore(config)
  const { rows } = await db.$client.query<{ id: string }>('select id from projects')
  for (const { id } of rows) {
    const [sample] = (await store.listTree(id)).files
    if (sample) await store.checkFile(id, sample.path)
  }
}

try {
  await check()
} catch {
  // Database errors can contain credentials, query parameters and file names.
  console.error('ColTex upgrade check failed (%s)', action)
  process.exitCode = 1
} finally {
  await db.$client.end()
}
