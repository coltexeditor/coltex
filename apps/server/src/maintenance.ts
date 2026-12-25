import fs from 'node:fs/promises'
import http from 'node:http'
import { setTimeout as sleep } from 'node:timers/promises'
import type { CollabServer } from './collab/server.ts'

type Jobs = {
  collab: CollabServer
  busy: () => boolean
  flush: () => Promise<void>
  pause: (paused: boolean) => void
}

/** Only the local deployment CLI can request transitions. The HTTP application
 * exposes a read-only status, including while the target database is guarded. */
export class Maintenance {
  private locked = false
  private noticeUntil = 0
  private countdown?: { until: number; controller: AbortController }
  private confirmed = false
  private serial = 0
  private readonly jobs: Jobs
  private readonly marker: string
  private readonly requests = new Set<object>()
  constructor(jobs: Jobs, marker: string) {
    this.jobs = jobs
    this.marker = marker
  }

  get phase() { return this.locked ? 'maintenance' : this.countdown || Date.now() < this.noticeUntil ? 'preparing' : 'ready' }
  get status() {
    // Relative time keeps clients with skewed clocks on the server's schedule.
    if (this.countdown) return { phase: this.phase, remainingMs: Math.max(0, this.countdown.until - Date.now()) }
    return this.confirmed ? { phase: this.phase, confirmed: true } : { phase: this.phase }
  }
  begin(req: object) { this.requests.add(req) }
  end(req: object) { this.requests.delete(req) }

  async command(action: string, timeout = 30000, countdownMs = 30000) {
    if (action === 'announce' && !this.locked && !this.countdown) {
      this.noticeUntil = Date.now() + 30 * 60_000
      this.jobs.collab.notifyUpgrade('coltex/preparing')
      return
    }
    if (action === 'cancel') {
      this.serial++
      this.countdown?.controller.abort()
      this.countdown = undefined
      this.confirmed = false
      await fs.rm(this.marker, { force: true })
      this.noticeUntil = 0
      this.locked = false
      this.jobs.pause(false)
      this.jobs.collab.resumeEditing()
      return
    }
    const resume = action === 'refreeze'
    if ((action !== 'freeze' && !resume) || this.locked !== resume || this.countdown) throw new Error('Unexpected upgrade state')
    if (resume) {
      await fs.access(this.marker)
      countdownMs = 0
      this.confirmed = false
    }
    const ticket = ++this.serial
    try {
      if (countdownMs > 0) {
        const controller = new AbortController()
        this.countdown = { until: Date.now() + countdownMs, controller }
        this.jobs.collab.startCountdown(this.countdown.until)
        await sleep(countdownMs, undefined, { signal: controller.signal })
        if (ticket !== this.serial) throw new Error('Upgrade cancelled')
        this.countdown = undefined
      }
      // The entire drain window is still available after editing stops.
      this.locked = true
      this.jobs.pause(true)
      const deadline = Date.now() + timeout
      if (!resume) await fs.writeFile(this.marker, 'paused', { mode: 0o600, flag: 'wx', flush: true })
      if (ticket !== this.serial) throw new Error('Upgrade cancelled')
      const drained = this.jobs.collab.pauseEditing()
      while (!drained() || this.requests.size || this.jobs.busy()) {
        if (Date.now() >= deadline || ticket !== this.serial) throw new Error('Unconfirmed edits or active jobs')
        await sleep(100)
      }
      await this.jobs.flush()
      if (ticket !== this.serial || !drained() || this.jobs.busy()) throw new Error('Upgrade interrupted')
      this.confirmed = true
      this.jobs.collab.notifyUpgrade('coltex/confirmed')
    } catch (err) {
      if (!resume && ticket === this.serial) await this.command('cancel')
      throw err
    }
  }

  async listen(socket: string) {
    // The original container can restart before the CLI has finished recovery.
    this.locked = await fs.stat(this.marker).then(() => true, err => {
      if (err.code !== 'ENOENT') throw err
      return false
    })
    if (this.locked) this.jobs.pause(true)
    await fs.rm(socket, { force: true })
    const server = http.createServer((req, res) => {
      if (req.method !== 'POST') return res.writeHead(405).end()
      const action = req.url!.slice(1)
      const starting = action === 'freeze' && !this.countdown
      const result = this.command(action)
      const countdown = starting && this.countdown
      // A disconnected CLI must not leave a delayed freeze behind.
      if (countdown) res.once('close', () => {
        if (!res.writableEnded && this.countdown === countdown) countdown.controller.abort()
      })
      void result.then(() => res.writeHead(204).end(), err => {
        console.error('Upgrade preparation failed:', err.message)
        res.writeHead(409).end()
      })
    })
    await new Promise<void>((resolve, reject) => server.once('error', reject).listen(socket, resolve))
    await fs.chmod(socket, 0o600)
    return server
  }
}
