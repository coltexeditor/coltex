import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { buffer } from 'node:stream/consumers'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import yazl from 'yazl'
import { AiSettings } from '@coltex/shared'
import { checkRelease, newer, signatureInput, unpack, type Release } from '../src/ai/runtime/artifact.ts'
import { PiRuntimeManager } from '../src/ai/runtime/manager.ts'
import { RUNTIME_API } from '../src/ai/runtime/wire.ts'
import type { PiProcess } from '../src/ai/runtime/process.ts'

const pair = generateKeyPairSync('ed25519')
const publicKey = pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
function release(version: string, bytes: Buffer): Release {
  const data: Omit<Release, 'signature'> = { version, api: RUNTIME_API, platform: `${process.platform}-${process.arch}`, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
  return { ...data, signature: sign(null, signatureInput(data), pair.privateKey).toString('base64') }
}

async function fixture(version: string, crash = false) {
  const zip = new yazl.ZipFile()
  const bytes = buffer(zip.outputStream)
  zip.addBuffer(Buffer.from(`
    process.on('message', ({ id, command }) => {
      if (command.method === 'available' && ${crash}) process.exit(3)
      const value = command.method === 'probe' ? { api: 1, version: '${version}' } : [{ id: 'local', models: [] }]
      setTimeout(() => process.send({ type: 'reply', id, value }), command.method === 'available' ? 400 : 0)
    })
  `), 'worker.ts')
  zip.end()
  return bytes
}

test('Pi signatures bind platform, API, version and bytes; version order is numeric', async () => {
  const bytes = Buffer.from('fixture')
  const r = release('1.10.0', bytes)
  assert.equal(newer(r.version, '1.9.9'), true)
  assert.equal(newer(r.version, r.version), false)
  assert.throws(() => newer('1.10.0-rc.1', r.version))
  assert.deepEqual(checkRelease(r, publicKey), r)
  for (const patch of [{ version: '1.11.0' }, { platform: 'other' }, { api: 2 }, { bytes: 1 }, { sha256: '0'.repeat(64) }]) {
    assert.throws(() => checkRelease({ ...r, ...patch }, publicKey))
  }
  await assert.rejects(unpack('', Buffer.from('changed'), r, publicKey), /Damaged/)
})

test('updates are opt-in, retry every 12 hours offline and stop when disabled', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'coltex-pi-timer-'))
  let checks = 0
  const manager = new PiRuntimeManager({
    dir, publicKey, ai: { getSettings: () => AiSettings.parse({}) },
    credentials: { read: async () => undefined, list: async () => [], modify: async () => undefined, delete: async () => {} },
    source: {
      latest: async () => { checks++; throw new Error('Offline') },
      upstream: async () => '1.11.0',
      download: async () => { throw new Error('Unexpected download') },
    },
  })
  t.after(async () => { manager.close(); await fs.rm(dir, { force: true, recursive: true }) })
  const advance = async (ms: number) => {
    t.mock.timers.tick(ms)
    do { await new Promise(resolve => setImmediate(resolve)) } while (manager.status().busy)
  }
  const interval = 12 * 60 * 60_000
  await manager.start()
  await advance(interval * 2)
  assert.equal(checks, 0)
  await manager.run({ action: 'automatic', enabled: true })
  await advance(5000)
  assert.equal(manager.status().error, 'Offline')
  assert.equal(manager.status().current, manager.status().bundled)
  await advance(interval - 1)
  assert.equal(checks, 1)
  await advance(1)
  assert.equal(checks, 2)
  await manager.run({ action: 'automatic', enabled: false })
  await advance(interval * 2)
  assert.equal(checks, 2)
})

test('signed upgrades drain old turns; a broken candidate, restart, rollback and crash keep a usable engine', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'coltex-pi-test-'))
  const settings = AiSettings.parse({})
  const ai = { getSettings: () => settings, runtime: undefined as PiProcess | undefined }
  let bytes = await fixture('91.0.0')
  let candidate = release('91.0.0', bytes)
  const create = () => new PiRuntimeManager({
    ai, dir, publicKey,
    credentials: { read: async () => undefined, list: async () => [], modify: async () => undefined, delete: async () => {} },
    source: { latest: async () => candidate, download: async () => bytes, upstream: async () => '92.0.0' },
  })
  let manager = create()
  t.after(async () => { manager.close(); await fs.rm(dir, { force: true, recursive: true }) })
  await manager.start()
  const original = manager.status().current
  const check = () => manager.run({ action: 'check' })
  const install = () => manager.run({ action: 'install', version: candidate.version })
  assert.ok((await install()).error)
  assert.equal((await check()).compatible, candidate.version)
  assert.equal((await install()).current, '91.0.0')
  const old = ai.runtime!
  const running = old.getAvailable()
  bytes = await fixture('91.0.1')
  candidate = release('91.0.1', bytes)
  await check()
  assert.equal((await install()).current, '91.0.1')
  await running
  assert.equal(old.alive, false)
  candidate = release('91.0.2', bytes)
  await check()
  assert.match((await install()).error!, /Incompatible/)
  assert.equal(manager.status().current, '91.0.1')
  manager.close()
  ai.runtime = undefined
  manager = create()
  await manager.start()
  assert.equal(manager.status().current, '91.0.1')
  await manager.run({ action: 'automatic', enabled: true })
  assert.equal((await manager.run({ action: 'rollback' })).current, '91.0.0')
  assert.equal(manager.status().automatic, false)
  assert.equal((await manager.run({ action: 'bundled' })).current, original)
  bytes = await fixture('91.0.3', true)
  candidate = release('91.0.3', bytes)
  await manager.run({ action: 'automatic', enabled: true })
  const background = manager.run({ action: 'check' }, true)
  await assert.rejects(check(), /busy/)
  assert.equal((await background).current, '91.0.3')
  await assert.rejects(ai.runtime!.getAvailable(), /disconnected/)
  await delay(50)
  assert.equal(manager.status().current, original)
  assert.equal(manager.status().automatic, false)
})
