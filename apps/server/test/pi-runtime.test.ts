import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { buffer } from 'node:stream/consumers'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import yazl from 'yazl'
import { createModels } from '@earendil-works/pi-ai'
import { AiSettings } from '@coltex/shared'
import { checkChannel, checkRelease, newer, unpack, type Release } from '../src/ai/runtime/artifact.ts'
import { PiRuntimeManager } from '../src/ai/runtime/manager.ts'
import { indexInput, signatureInput } from '../src/ai/runtime/channel.ts'
import { RUNTIME_API } from '../src/ai/runtime/wire.ts'
import type { PiProcess } from '../src/ai/runtime/process.ts'

const pair = generateKeyPairSync('ed25519')
const publicKey = pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
function release(version: string, bytes: Buffer, catalog?: string): Release {
  const data: Omit<Release, 'signature'> = { version, catalog, api: RUNTIME_API, platform: `${process.platform}-${process.arch}`, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
  return { ...data, signature: sign(null, signatureInput(data), pair.privateKey).toString('base64') }
}

const credentials = { read: async () => undefined, list: async () => [], modify: async () => undefined, delete: async () => {} }
const legacy = (r: Release) => ({ 'org.coltex.pi.release': JSON.stringify(r) })
const noCatalog = async () => assert.fail('Unexpected catalog request')

function worker(version: string, crash = false) {
  return Buffer.from(`
    process.on('message', ({ id, command }) => {
      if (command.method === 'available' && ${crash}) process.exit(3)
      const value = command.method === 'probe' ? { api: 1, version: '${version}' } : [{ id: 'local', models: [] }]
      setTimeout(() => process.send({ type: 'reply', id, value }), command.method === 'available' ? 400 : 0)
    })
  `)
}

async function fixture(version: string, crash = false) {
  const zip = new yazl.ZipFile()
  const bytes = buffer(zip.outputStream)
  zip.addBuffer(worker(version, crash), 'worker.ts')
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

test('bundled deployments can check upstream without trusting or installing a package', async () => {
  const manager = new PiRuntimeManager({
    dir: os.tmpdir(), ai: { getSettings: () => AiSettings.parse({}) },
    credentials,
    source: {
      catalog: noCatalog, channel: async () => assert.fail('no signing key, no registry request'),
      upstream: async () => '91.0.0',
      download: async () => assert.fail('no downloads'),
    },
  })
  await manager.start()
  const status = await manager.run({ action: 'check' })
  assert.equal(status.upstream, '91.0.0')
  assert.equal(status.current, status.bundled)
  assert.equal(status.compatible, null)
  assert.ok(status.checkedAt)
  await assert.rejects(manager.run({ action: 'install', version: '91.0.0' }), /signing key/)
  await assert.rejects(manager.run({ action: 'automatic', enabled: true }), /signing key/)
  manager.close()
})

test('updates are opt-in, retry every 12 hours offline and stop when disabled', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'coltex-pi-timer-'))
  let checks = 0
  const manager = new PiRuntimeManager({
    dir, publicKey, ai: { getSettings: () => AiSettings.parse({}) },
    credentials,
    source: {
      catalog: noCatalog, channel: async () => { checks++; throw new Error('Offline') },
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
  assert.equal(manager.status().checkedAt, null)
  assert.equal(manager.status().upstream, '1.11.0')
  assert.equal(manager.status().current, manager.status().bundled)
  await advance(interval - 1)
  assert.equal(checks, 1)
  await advance(1)
  assert.equal(checks, 2)
  await manager.run({ action: 'automatic', enabled: false })
  await advance(interval * 2)
  assert.equal(checks, 2)
})

test('signed upgrades drain old turns; a broken candidate, restart, bundled fallback and crash keep a usable engine', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'coltex-pi-test-'))
  const settings = AiSettings.parse({})
  const ai = { getSettings: () => settings, runtime: undefined as PiProcess | undefined }
  let bytes = await fixture('91.0.0')
  let candidate = release('91.0.0', bytes)
  const create = () => new PiRuntimeManager({
    ai, dir, publicKey,
    credentials,
    source: { catalog: noCatalog, channel: async () => legacy(candidate), download: async () => bytes, upstream: async () => '92.0.0' },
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
  assert.equal((await manager.run({ action: 'bundled' })).current, original)
  assert.equal(manager.status().automatic, false)
  assert.deepEqual(await archivesIn(dir), [])
  bytes = await fixture('91.0.3', true)
  candidate = release('91.0.3', bytes)
  await manager.run({ action: 'automatic', enabled: true })
  const background = manager.run({ action: 'check' }, true)
  await assert.rejects(check(), /busy/)
  assert.equal((await background).current, '91.0.3')
  await assert.rejects(ai.runtime!.getAvailable(), /disconnected/)
  await delay(50)
  assert.deepEqual(await archivesIn(dir), [])
  assert.equal(manager.status().current, original)
  assert.equal(manager.status().automatic, false)
})

function channel(entries: Release[]) {
  const versions = JSON.stringify(entries)
  const input = indexInput(entries[0]!.platform, versions)
  return {
    ...legacy(entries[0]!),
    'org.coltex.pi.versions': versions,
    'org.coltex.pi.signature': sign(null, input, pair.privateKey).toString('base64'),
  }
}

test('the channel binds the version list and each catalog to a tested archive', () => {
  const r = release('1.11.0', Buffer.from('zip'), '0'.repeat(64))
  const index = channel([r])
  assert.deepEqual(checkChannel(index, publicKey).versions.get(r.version), r)
  assert.throws(() => checkChannel({ ...index, 'org.coltex.pi.versions': '[]' }, publicKey), /signature/)
  assert.throws(() => checkChannel(channel([{ ...r, catalog: '1'.repeat(64) }]), publicKey), /signature/)
  assert.throws(() => checkChannel(channel([r, r]), publicKey), /index/)
  assert.throws(() => checkChannel({ ...index, ...legacy(release('2.0.0', Buffer.from('zip'))) }, publicKey), /match/)
})

async function archivesIn(dir: string) {
  return (await fs.readdir(dir)).filter(name => /^[a-f0-9]{64}\./.test(name))
}

test('signed history: metadata-only preview, verified installs, bounded cache and offline recovery', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'coltex-pi-cache-'))
  const models = createModels({ credentials })
  const settings = AiSettings.parse({})
  const ai = { models, getSettings: () => settings, runtime: undefined as PiProcess | undefined }
  const archives = new Map<string, Buffer>()
  const catalogs = new Map<string, Buffer>()
  const entry = async (version: string) => {
    const bytes = await fixture(version)
    const data = Buffer.from(JSON.stringify([{ id: 'local', models: [version] }]))
    const digest = createHash('sha256').update(data).digest('hex')
    catalogs.set(digest, data)
    archives.set(version, bytes)
    return release(version, bytes, digest)
  }
  const entries = await Promise.all(['1.12.0', '1.11.0'].map(entry))
  let offline = false
  let corrupt = ''
  let lists = 0
  let upstreamChecks = 0
  let previews = 0
  const downloads: string[] = []
  const create = (): PiRuntimeManager => new PiRuntimeManager({
    dir, ai, credentials, publicKey,
    source: {
      channel: async () => {
        lists++
        if (offline) throw new Error('Offline')
        return channel(entries)
      },
      upstream: async () => { upstreamChecks++; return entries[0]!.version },
      catalog: async digest => {
        previews++
        assert.equal(offline, false)
        return corrupt === 'catalog' ? Buffer.from('[]') : catalogs.get(digest)!
      },
      download: async (r, progress) => {
        downloads.push(r.version)
        assert.equal(offline, false)
        assert.equal(manager.status().target, r.version)
        progress(42)
        assert.deepEqual(manager.status().download, { received: 42, total: r.bytes })
        return corrupt === 'archive' ? Buffer.from('bad') : archives.get(r.version)!
      },
    },
  })
  let manager = create()
  t.after(async () => { manager.close(); await fs.rm(dir, { recursive: true, force: true }) })
  const install = (version: string) => manager.run({ action: 'install', version })
  await manager.start()
  const { bundled, versions } = manager.status()
  assert.equal(bundled, '1.2.0')
  assert.deepEqual(versions, [bundled])
  assert.equal(manager.status().checkedAt, null)
  assert.equal(manager.status().compatible, null)
  await assert.rejects(manager.compare('1.11.0'), /catalog/)
  assert.match((await install('1.11.0')).error!, /Check/)
  await manager.run({ action: 'check' }, true)
  assert.equal(lists, 0)
  assert.equal(manager.status().current, bundled)
  assert.equal(manager.status().automatic, false)
  assert.equal((await manager.compare(bundled)).changes.length, 0)
  assert.equal(upstreamChecks, 0)
  const checked = await manager.run({ action: 'check' })
  assert.ok(checked.checkedAt)
  assert.deepEqual(manager.status().versions, [bundled, '1.12.0', '1.11.0'])
  assert.equal(lists, 1)
  assert.equal(upstreamChecks, 1)
  offline = true
  const failed = await manager.run({ action: 'check' })
  assert.equal(failed.error, 'Offline')
  assert.equal(failed.checkedAt, checked.checkedAt)
  assert.deepEqual(manager.status().versions, checked.versions)
  assert.equal(lists, 2)
  offline = false
  assert.equal(checked.compatible, '1.12.0')
  assert.equal(checked.current, bundled)
  assert.deepEqual(downloads, [])
  assert.equal(previews, 0)
  assert.ok((await install('1.1.0')).error)
  await assert.rejects(manager.compare('../unknown'), /catalog/)
  corrupt = 'catalog'
  await assert.rejects(manager.compare('1.11.0'), /Damaged/)
  corrupt = ''
  settings.auto.judge = { provider: 'local', id: 'missing' }
  const diff = await manager.compare('1.11.0')
  assert.deepEqual(diff.missing, ['local/missing'])
  assert.deepEqual(diff.changes[0]!.added, ['1.11.0'])
  assert.deepEqual(downloads, [])
  assert.match((await install('1.11.0')).error!, /routing model/)
  settings.auto.judge = null
  await manager.run({ action: 'automatic', enabled: true })
  assert.equal((await install('1.11.0')).current, '1.11.0')
  assert.equal(manager.status().automatic, false)
  assert.equal(manager.status().download, undefined)
  assert.equal(manager.status().target, undefined)
  assert.equal(previews, 2)
  corrupt = 'archive'
  assert.match((await install('1.12.0')).error!, /Damaged/)
  assert.deepEqual(await archivesIn(dir), [entries[1]!.sha256 + '.zip'])
  assert.equal(manager.status().current, '1.11.0')
  corrupt = ''
  assert.equal((await install('1.12.0')).current, '1.12.0')
  assert.deepEqual(await archivesIn(dir), [entries[0]!.sha256 + '.zip'])
  // A scheduled change follows the same one-archive policy as a manual switch.
  entries.unshift(await entry('1.13.0'))
  await manager.run({ action: 'automatic', enabled: true })
  assert.equal((await manager.run({ action: 'check' }, true)).current, '1.13.0')
  assert.equal(manager.status().automatic, true)
  assert.deepEqual(await archivesIn(dir), [entries[0]!.sha256 + '.zip'])
  const count = downloads.length
  const checkedAt = manager.status().checkedAt
  manager.close()
  ai.runtime = undefined
  offline = true
  manager = create()
  await manager.start()
  assert.equal(manager.status().current, '1.13.0')
  assert.deepEqual(manager.status().versions, [bundled, '1.13.0', '1.12.0', '1.11.0'])
  assert.equal(manager.status().checkedAt, checkedAt)
  assert.equal(manager.status().compatible, '1.13.0')
  assert.equal(lists, 3)
  assert.equal((await manager.compare(bundled)).target, bundled)
  assert.equal((await manager.run({ action: 'bundled' })).current, bundled)
  assert.deepEqual(await archivesIn(dir), [])
  assert.equal(downloads.length, count)
  assert.equal(JSON.parse(await fs.readFile(path.join(dir, 'state.json'), 'utf8')).selectedBundle, bundled)

  // Every non-current selection downloads on confirmation, including the immediately prior version.
  offline = false
  for (const version of ['1.13.0', '1.11.0', '1.13.0', '1.12.0']) {
    const before: number = downloads.length
    assert.equal((await manager.compare(version)).target, version)
    assert.equal(downloads.length, before)
    assert.equal((await install(version)).current, version)
    assert.deepEqual(downloads.slice(before), [version])
    assert.deepEqual(await archivesIn(dir), [entries.find(r => r.version === version)!.sha256 + '.zip'])
  }
  assert.equal((await install('1.12.0')).current, '1.12.0')
  assert.equal(downloads.length, count + 4)
  assert.equal(lists, 3)
  assert.equal(upstreamChecks, 3)
  manager.close()
  ai.runtime = undefined

  // A damaged index cannot supply installers or prevent recovery from a signed local archive.
  offline = true
  const file = path.join(dir, 'channel.json')
  const saved = JSON.parse(await fs.readFile(file, 'utf8'))
  saved.annotations['org.coltex.pi.versions'] = '[]'
  await fs.writeFile(file, JSON.stringify(saved))
  manager = create()
  await manager.start()
  assert.equal(manager.status().current, '1.12.0')
  assert.equal(manager.status().checkedAt, null)
  assert.equal(manager.status().compatible, null)
  assert.deepEqual(manager.status().versions, [bundled])
  assert.match((await install('1.11.0')).error!, /Check/)
  assert.equal(lists, 3)
  manager.close()
  ai.runtime = undefined
  await fs.writeFile(path.join(dir, entries[1]!.sha256 + '.zip'), 'damaged')
  manager = create()
  await manager.start()
  assert.equal(manager.status().current, bundled)
  assert.match(manager.status().error!, /unavailable/)
  assert.equal(downloads.length, count + 4)
})

test('ColTex upgrades retain a selected Pi even below the image default and migrate old two-archive caches offline', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'coltex-pi-upgrade-'))
  const settings = AiSettings.parse({})
  const ai = { getSettings: () => settings, runtime: undefined as PiProcess | undefined }
  const selected = await fixture('1.1.0')
  const current = release('1.1.0', selected, '1'.repeat(64))
  const previous = release('1.11.0', await fixture('1.11.0'))
  const file = path.join(dir, 'state.json')
  const request = t.mock.method(globalThis, 'fetch', async () => assert.fail('offline upgrade'))
  t.after(async () => { ai.runtime?.stop(); await fs.rm(dir, { force: true, recursive: true }) })
  for (const automatic of [false, true]) {
    await fs.writeFile(file, JSON.stringify({ current, previous, automatic }))
    await fs.writeFile(path.join(dir, current.sha256 + '.zip'), selected)
    for (const name of [previous.sha256 + '.zip', previous.sha256 + '.json', current.sha256 + '.json', previous.sha256 + '.zip.tmp']) {
      await fs.writeFile(path.join(dir, name), 'obsolete')
    }
    const manager = new PiRuntimeManager({ dir, publicKey, credentials, ai })
    try {
      await manager.start(true)
      assert.equal(manager.status().current, '1.1.0')
      assert.equal(manager.status().automatic, automatic)
      assert.deepEqual(await archivesIn(dir), [current.sha256 + '.zip'])
      assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf8')), { current, automatic })
      assert.equal(request.mock.callCount(), 0)
    } finally {
      manager.close()
      ai.runtime = undefined
    }
  }
})

test('when an upgrade bundles the selected Pi, it drops the duplicate archive but keeps the explicit choice', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'coltex-pi-bundled-'))
  const settings = AiSettings.parse({})
  const ai = { getSettings: () => settings, runtime: undefined as PiProcess | undefined }
  const manager = new PiRuntimeManager({ dir, publicKey, credentials, ai })
  t.after(async () => { manager.close(); await fs.rm(dir, { force: true, recursive: true }) })
  const { bundled } = manager.status()
  const bytes = await fixture(bundled)
  const current = release(bundled, bytes)
  const file = path.join(dir, 'state.json')
  await fs.writeFile(file, JSON.stringify({ current, automatic: true }))
  await fs.writeFile(path.join(dir, current.sha256 + '.zip'), bytes)
  await manager.start(true)
  assert.equal(manager.status().error, null)
  assert.equal(manager.status().current, bundled)
  assert.equal(ai.runtime, undefined)
  assert.deepEqual(await archivesIn(dir), [])
  assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf8')), { current: null, selectedBundle: bundled, automatic: true })
})

test('only a ColTex upgrade can fetch a previously selected image version, never an unrelated newer release', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'coltex-pi-former-default-'))
  const settings = AiSettings.parse({})
  const ai = { getSettings: () => settings, runtime: undefined as PiProcess | undefined }
  const bytes = await fixture('1.1.0')
  const selected = release('1.1.0', bytes, '1'.repeat(64))
  const latest = release('1.12.0', Buffer.from('other'), '2'.repeat(64))
  const requests: string[] = []
  let available = false
  const source = {
    channel: async () => { requests.push('channel'); return channel(available ? [latest, selected] : [latest]) },
    upstream: async () => assert.fail('unexpected npm check'),
    download: async (r: Release) => { requests.push(r.version); return bytes },
    catalog: noCatalog,
  }
  const create = () => new PiRuntimeManager({ dir, publicKey, credentials, ai, source })
  const file = path.join(dir, 'state.json')
  const pin = { current: null, automatic: false, selectedBundle: selected.version }
  await fs.writeFile(file, JSON.stringify(pin))
  let manager = create()
  t.after(async () => { manager.close(); await fs.rm(dir, { force: true, recursive: true }) })
  await manager.start()
  assert.deepEqual(requests, [])
  assert.equal(manager.status().current, manager.status().bundled)
  manager.close()
  manager = create()
  await manager.start(true)
  assert.equal(manager.status().current, manager.status().bundled)
  assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf8')), pin)
  assert.deepEqual(requests, ['channel'])
  available = true
  manager.close()
  manager = create()
  await manager.start(true)
  assert.equal(manager.status().current, selected.version)
  assert.deepEqual(requests, ['channel', 'channel', '1.1.0'])
  assert.deepEqual(await archivesIn(dir), [selected.sha256 + '.zip'])
  manager.close()
  ai.runtime = undefined
  manager = create()
  await manager.start()
  assert.equal(manager.status().current, selected.version)
  assert.deepEqual(manager.status().versions, [manager.status().bundled, latest.version, selected.version])
  assert.deepEqual(requests, ['channel', 'channel', '1.1.0'])
})

test('registry requests keep previews small and an automatic upgrade to the bundled version stays enabled', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'coltex-pi-requests-'))
  const settings = AiSettings.parse({})
  const ai = { models: createModels({ credentials }), getSettings: () => settings }
  const manager = new PiRuntimeManager({ dir, ai, credentials, publicKey })
  t.after(async () => { manager.close(); await fs.rm(dir, { recursive: true, force: true }) })
  const catalog = Buffer.from('[{"id":"local","models":[]}]')
  const digest = createHash('sha256').update(catalog).digest('hex')
  const bytes = await fixture('1.1.0')
  const old = release('1.1.0', bytes, digest)
  const latest = release(manager.status().bundled, Buffer.from('bundled'), digest)
  const blobs: string[] = []
  const base = 'https://ghcr.io/v2/coltexeditor/coltex-pi-runtime'
  t.mock.method(globalThis, 'fetch', async (input: string | URL, options: RequestInit) => {
    const url = String(input)
    if (url.startsWith('https://ghcr.io/token?')) return Response.json({ token: 'registry-token' })
    if (url.startsWith('https://registry.npmjs.org/')) return Response.json({ version: '99.0.0' })
    if (url === 'https://pkg-containers.githubusercontent.com/archive') {
      assert.equal(options.headers, undefined)
      return new Response(bytes)
    }
    assert.equal(new Headers(options.headers).get('authorization'), 'Bearer registry-token')
    if (url === base + '/manifests/v1-' + latest.platform) return Response.json({ annotations: channel([latest, old]) })
    blobs.push(url)
    if (url === base + '/blobs/sha256:' + digest) return new Response(catalog)
    if (url === base + '/blobs/sha256:' + old.sha256) {
      return Response.redirect('https://pkg-containers.githubusercontent.com/archive', 307)
    }
    throw new Error('Unexpected request')
  })
  await manager.start()
  assert.equal(manager.status().compatible, null)
  assert.equal((await manager.run({ action: 'check' })).compatible, latest.version)
  assert.deepEqual(blobs, [])
  await manager.compare(old.version)
  assert.deepEqual(blobs, [base + '/blobs/sha256:' + digest])
  const installed = await manager.run({ action: 'install', version: old.version })
  assert.equal(installed.error, null)
  assert.equal(installed.current, old.version)
  await manager.run({ action: 'automatic', enabled: true })
  const status = await manager.run({ action: 'check' }, true)
  assert.equal(status.current, latest.version)
  assert.equal(status.automatic, true)
  assert.equal(status.upstream, '99.0.0')
  assert.deepEqual(blobs, [base + '/blobs/sha256:' + digest, base + '/blobs/sha256:' + old.sha256])
})

test('legacy image selections migrate offline without running or fetching a removed worker', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'coltex-pi-migrate-'))
  await fs.writeFile(path.join(dir, 'state.json'), JSON.stringify({
    current: { image: true, version: '1.2.0' }, previous: { image: true, version: '1.5.2' }, automatic: false,
  }))
  const manager = new PiRuntimeManager({ dir, publicKey, credentials, ai: { getSettings: () => AiSettings.parse({}) } })
  t.after(async () => { manager.close(); await fs.rm(dir, { recursive: true, force: true }) })
  const request = t.mock.method(globalThis, 'fetch', async () => assert.fail('offline migration'))
  await manager.start()
  const status = manager.status()
  assert.equal(status.current, status.bundled)
  assert.ok(!('previous' in status))
  assert.equal(status.automatic, false)
  assert.equal(request.mock.callCount(), 0)
})
