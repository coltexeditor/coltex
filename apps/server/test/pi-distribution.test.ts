import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, generateKeyPairSync } from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { readIndex, signatureInput, verifySignature } from '../src/ai/runtime/channel.ts'

const scripts = path.resolve(import.meta.dirname, '../scripts')
const platforms = ['linux-x64', 'linux-arm64']
const sha = (value: string) => createHash('sha256').update(value).digest('hex')

test('Pi publisher bootstraps both channels, skips current, and carries signed history forward without rebuilding it', async t => {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'coltex-pi-channel-'))
  t.after(() => fs.rm(cwd, { recursive: true, force: true }))
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const env = {
    PI_PUBLIC_KEY: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
    GITHUB_OUTPUT: path.join(cwd, 'out'), RUNNER_TEMP: cwd, SKIP_CURRENT: 'true',
  }
  const downloads: string[] = JSON.parse(await fs.readFile(path.join(scripts, 'pi-versions.json'), 'utf8'))
  const mock = path.join(cwd, 'registry.mjs')
  await fs.writeFile(mock, `
    import fs from 'node:fs'
    globalThis.fetch = async url => {
      if (url.startsWith('https://registry.npmjs.org/')) {
        const latest = process.env.LATEST
        const time = Object.fromEntries([...${JSON.stringify(downloads)}, latest].map(v => [v, '2001-01-01']))
        if (process.env.RECENT && url.endsWith('pi-ai')) time[latest] = new Date().toISOString()
        return Response.json({ 'dist-tags': { latest }, time })
      }
      if (url.startsWith('https://ghcr.io/token?')) return Response.json({ token: 'test' })
      const file = url.split('/').pop() + '.json'
      return fs.existsSync(file) ? new Response(fs.readFileSync(file)) : new Response(null, { status: 404 })
    }`)
  const discover = async (latest: string, recent = '') => {
    await fs.writeFile(env.GITHUB_OUTPUT, '')
    execFileSync(process.execPath, ['--import', mock, path.join(scripts, 'pi-discover.ts')], {
      cwd, env: { ...env, LATEST: latest, RECENT: recent },
    })
    return Object.fromEntries((await fs.readFile(env.GITHUB_OUTPUT, 'utf8')).trim().split('\n').map(line => line.split('=')))
  }
  const publish = async (versions: string[], expected: string[]) => {
    for (const platform of platforms) {
      for (const v of versions) {
        const name = platform + '-' + v
        await fs.writeFile(path.join(cwd, name + '.zip'), 'archive-' + name)
        await fs.writeFile(path.join(cwd, name + '.catalog.json'), JSON.stringify([{ id: name, models: [] }]))
      }
    }
    execFileSync(process.execPath, [path.join(scripts, 'pi-sign.ts'), ...versions], {
      cwd, env: { ...env, PI_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64') },
    })
    for (const platform of platforms) {
      const name = platform + '-' + versions[0]
      const file = path.join(cwd, name + '.json')
      const { annotations, layers } = JSON.parse(await fs.readFile(file, 'utf8'))
      const latest = JSON.parse(annotations['org.coltex.pi.release'])
      assert.equal(latest.catalog, undefined)
      verifySignature(signatureInput(latest), latest.signature, env.PI_PUBLIC_KEY)
      const entries = readIndex(annotations, platform, env.PI_PUBLIC_KEY)
      assert.deepEqual(entries.map(r => r.version), expected)
      assert.equal(layers[0].digest, 'sha256:' + entries[0]!.sha256)
      assert.equal(layers[1].digest, 'sha256:' + entries[0]!.catalog)
      for (const r of entries) {
        verifySignature(signatureInput(r), r.signature, env.PI_PUBLIC_KEY)
        const id = platform + '-' + r.version
        assert.equal(r.platform, platform)
        assert.equal(r.sha256, sha('archive-' + id))
        assert.equal(r.catalog, sha(JSON.stringify([{ id, models: [] }])))
      }
      await fs.copyFile(file, path.join(cwd, 'v1-' + platform + '.json'))
    }
  }

  assert.equal((await discover('1.12.0', 'recent')).decision, 'waiting')
  const first = await discover('1.12.0')
  assert.equal(first.decision, 'candidate')
  const all = ['1.12.0', '1.11.0']
  assert.equal((await discover('1.13.0')).versions, '1.13.0 1.12.0 1.11.0')
  assert.deepEqual(first.versions.split(' '), all)
  await publish(all, all)
  assert.equal((await discover('1.12.0')).decision, 'current')
  const next = await discover('90.0.0')
  assert.equal(next.versions, '90.0.0')
  await publish([next.versions], ['90.0.0', ...all])
  assert.equal((await discover('90.0.0')).decision, 'current')
})
