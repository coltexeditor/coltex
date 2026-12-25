import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

/**
 * Builds of different projects must not see each other. TeX itself can read
 * any file (TeX Live made openin_any a no-op) and latexmk runs a project's
 * latexmkrc, which is Perl, so a build is untrusted code. The worker runs as
 * root in the container with a few capabilities (compose) and starts every
 * program a build runs as a user of the project's own, which has none:
 *
 * - /data/projects is the server's and 0700 (the worker copies sources);
 * - /work is 0711 and each compile directory 0710 for traversal by SyncTeX;
 * - /data/outputs is 0711 and each project's outputs group-readable by its
 *   project's group only, owned by the server's user (who serves them);
 * - children get a short environment (no Valkey password), a process limit,
 *   and whatever is left of a project's processes is killed after its run.
 *
 * Without root (a worker run by hand) nothing is switched: builds aren't
 * isolated then, which the worker says when it starts.
 */

export type User = { uid: number; gid: number }

export const isolated = process.getuid?.() === 0

const int = (v: string | undefined, fallback: number) => {
  const n = Number.parseInt(v ?? '', 10)
  return Number.isInteger(n) && n >= 0 ? n : fallback
}

/** The server's user, who owns the data folders and reads the outputs. */
export const serverUser: User = { uid: int(process.env.COLTEX_UID, 1000), gid: int(process.env.COLTEX_GID, 1000) }

/** TeX Live lookups (package sources and manuals) and their caches. */
export const lookupUser: User = { uid: 9_999_999, gid: 9_999_999 }

// The worker owns the whole volume. Reserve IDs for every existing project
// during prepare(), before any job can run. Reapply ownership on each boot.
export class ProjectUsers {
  private readonly assigned = new Map<string, User>()
  private readonly used = new Set<number>([serverUser.uid, serverUser.gid, serverUser.uid - 1_000_000_000])

  get(id: string, seed = crypto.createHash('sha256').update(id).digest().readUInt32BE(0)): User {
    const known = this.assigned.get(id)
    if (known) return known
    let n = seed % 1_000_000_000
    while (this.used.has(10_000_000 + n)) n = (n + 1) % 1_000_000_000
    const uid = 10_000_000 + n
    this.used.add(uid)
    const user = { uid, gid: uid }
    this.assigned.set(id, user)
    return user
  }
}

const users = new ProjectUsers()
export function projectUser(projectId: string): User {
  return users.get(projectId)
}

// Read published outputs through the project group, but never run as
// the build UID: its processes are killed after each TeX or Word task.
export function outputReader(projectId: string): User {
  const { uid, gid } = projectUser(projectId)
  return { uid: uid + 1_000_000_000, gid }
}

/** Options for spawn/execFile: run as `user` when the worker can switch. */
export function runAs(user: User): { uid?: number; gid?: number } {
  return isolated ? { uid: user.uid, gid: user.gid } : {}
}

/** Processes a single project may have at once (RLIMIT_NPROC is per user). */
const MAX_PROCESSES = 256

/** The command line that starts `command` with the process limit (prlimit), when isolated. */
export function limited(command: string, args: string[]): [string, string[]] {
  return isolated ? ['prlimit', [`--nproc=${MAX_PROCESSES}`, '--', command, ...args]] : [command, args]
}

/** What a build's programs get from the environment: nothing of the worker's own. */
export function childEnv(extra: Record<string, string>): NodeJS.ProcessEnv {
  const keep = ['PATH', 'LANG', 'LC_ALL', 'TEXLIVE_INSTALL_NO_CONTEXT_CACHE', 'NOPERLDOC', 'TZ']
  const env: NodeJS.ProcessEnv = {}
  for (const k of keep) if (process.env[k] !== undefined) env[k] = process.env[k]
  return { ...env, ...extra }
}

/** Give a tree to `user` (the worker writes files as root). Symbolic links are changed, not followed. */
export async function ownTree(dir: string, user: User, mode?: { dir: number; file: number }): Promise<void> {
  if (!isolated) return
  const walk = async (p: string, isDir: boolean) => {
    await fs.lchown(p, user.uid, user.gid)
    if (mode) await fs.chmod(p, isDir ? mode.dir : mode.file)
    if (!isDir) return
    for (const e of await fs.readdir(p, { withFileTypes: true })) {
      if (e.isSymbolicLink()) await fs.lchown(path.join(p, e.name), user.uid, user.gid)
      else await walk(path.join(p, e.name), e.isDirectory())
    }
  }
  const st = await fs.lstat(dir).catch(() => undefined)
  if (st && !st.isSymbolicLink()) await walk(dir, st.isDirectory())
}

/** A compile directory: its project's alone. */
export async function ownWorkDir(dir: string, user: User): Promise<void> {
  if (!isolated) return
  await ownTree(dir, user)
  // SyncTeX resolves source paths with this as its working directory.
  await fs.chmod(dir, 0o710)
}

/** A project's outputs: the server's, readable by the project's group (SyncTeX runs as the project). */
export async function shareOutputs(dir: string, user: User): Promise<void> {
  await ownTree(dir, { uid: serverUser.uid, gid: user.gid }, { dir: 0o750, file: 0o640 })
}

/** Older builds were already shared at startup or when published. */
export async function shareBuild(dir: string, user: User): Promise<void> {
  if (!isolated) return
  await shareOutputs(dir, user)
  const parent = path.dirname(dir)
  await fs.lchown(parent, serverUser.uid, user.gid)
  await fs.chmod(parent, 0o750)
}

/**
 * Kill what is left of a user's processes (a build may start ones that leave
 * its process group). Run only when that project has nothing running.
 */
export async function killUser(user: User): Promise<void> {
  if (!isolated) return
  // A detached descendant may still be exiting or may have forked while
  // /proc was being scanned. Never hand the directory back to root until quiet.
  for (let attempt = 0; attempt < 100; attempt++) {
    let found = false
    for (const name of await fs.readdir('/proc')) {
      if (!/^\d+$/.test(name)) continue
      const st = await fs.stat(`/proc/${name}`).catch(err => {
        if (err.code !== 'ENOENT') throw err
      })
      if (st?.uid !== user.uid) continue
      found = true
      try { process.kill(Number(name), 'SIGKILL') }
      catch (err) { if ((err as NodeJS.ErrnoException).code !== 'ESRCH') throw err }
    }
    if (!found) return
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  throw new Error('Project processes did not stop')
}

/**
 * At start: /work and the outputs closed to builds, compile directories left
 * by earlier versions (owned by the worker's old user) made private.
 */
export async function prepare(dirs: { workDir: string; outputsDir: string }): Promise<void> {
  if (!isolated) {
    console.warn('[compiler] not running as root: builds of different projects are not isolated from each other')
    return
  }
  await fs.mkdir(dirs.workDir, { recursive: true })
  await fs.chown(dirs.workDir, 0, 0)
  await fs.chmod(dirs.workDir, 0o711)
  // Reserve the same disjoint identities before opening any worker queue.
  // Old scratch directories are disposable and may contain links.
  const existing = await fs.readdir(dirs.workDir, { withFileTypes: true })
  for (const e of existing) {
    if (!e.name.startsWith('.') && e.isDirectory()) projectUser(e.name)
  }
  for (const e of existing) {
    const full = path.join(dirs.workDir, e.name)
    if (e.isSymbolicLink()) { await fs.unlink(full); continue }
    if (!e.isDirectory()) continue
    if (e.name === '.trials' || e.name === '.word') {
      await fs.rm(full, { recursive: true, force: true })
      continue
    }
    if (e.name === '.texmf-var' || e.name === '.texdoc-cache') await ownTree(full, lookupUser)
    else if (e.name.startsWith('.')) await ownTree(full, { uid: 0, gid: 0 })
    if (e.name.startsWith('.')) await fs.chmod(full, e.name === '.trials' || e.name === '.word' ? 0o711 : 0o700)
    else await ownWorkDir(full, projectUser(e.name))
  }
  for (const d of ['.trials', '.word']) {
    await fs.mkdir(path.join(dirs.workDir, d), { recursive: true, mode: 0o711 })
    await fs.chmod(path.join(dirs.workDir, d), 0o711)
  }
  for (const d of ['.texmf-var', '.texdoc-cache']) {
    await fs.mkdir(path.join(dirs.workDir, d), { recursive: true })
    await ownTree(path.join(dirs.workDir, d), lookupUser)
    await fs.chmod(path.join(dirs.workDir, d), 0o700)
  }
  await fs.chmod(dirs.outputsDir, 0o711)
  for (const e of await fs.readdir(dirs.outputsDir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue
    const full = path.join(dirs.outputsDir, e.name)
    if (e.name.startsWith('.')) await ownTree(full, serverUser, { dir: 0o700, file: 0o600 })
    else await shareOutputs(full, projectUser(e.name))
  }
}

export type RunResult = { exitCode: number | null; timedOut: boolean; output: string; stderr: string }

/**
 * Run a build's program (latexmk, pandoc) as `user`, in its own process
 * group, keeping the tail of what it prints. It is done when the program
 * exits: processes it left behind (in the group or not) may still hold its
 * output open, so they don't keep the build waiting; they are killed. After
 * `timeoutMs` everything of the run is killed.
 */
export function runProcess(command: string, args: string[], o: { cwd: string; env: NodeJS.ProcessEnv; user?: User; timeoutMs: number }): Promise<RunResult> {
  return new Promise(resolve => {
    const [cmd, cmdArgs] = o.user ? limited(command, args) : [command, args]
    const child = spawn(cmd, cmdArgs, { cwd: o.cwd, detached: true, env: o.env, stdio: ['ignore', 'pipe', 'pipe'], ...(o.user ? runAs(o.user) : {}) })
    let output = ''
    let stderr = ''
    const append = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-20_000)
    }
    child.stdout.on('data', append)
    // Keep stderr separately: later TeX passes can push a tool failure out
    // of the combined tail before latexmk exits.
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-20_000)
      append(chunk)
    })
    const killGroup = () => {
      try {
        process.kill(-child.pid!, 'SIGKILL')
      } catch {}
    }
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      killGroup()
      if (o.user) void killUser(o.user).catch(() => {})
    }, o.timeoutMs)
    let done = false
    const finish = (exitCode: number | null) => {
      if (done) return
      done = true
      clearTimeout(timer)
      child.stdout.destroy()
      child.stderr.destroy()
      killGroup()
      resolve({ exitCode, timedOut, output, stderr })
    }
    child.on('exit', code => {
      // What is still buffered arrives with 'close'; a leftover process holding the pipes
      // would keep that from ever coming.
      const grace = setTimeout(() => finish(code), 500)
      child.once('close', () => {
        clearTimeout(grace)
        finish(code)
      })
    })
    child.on('error', err => {
      output = String(err)
      finish(null)
    })
  })
}
