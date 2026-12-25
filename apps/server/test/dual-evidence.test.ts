import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { healthySoakCounters } from '../benchmarks/validation/soak-evidence.ts'

const source = new URL('../benchmarks/validation/', import.meta.url)

test('the active sampler reports explicit idle counters after every reset', () => {
  const metrics = new URL('../src/soak-metrics.ts', import.meta.url)
  const probe = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { countSoakEvent, sampleSoakMetrics } from '${metrics.href}'
    const idle = sampleSoakMetrics()
    countSoakEvent('reviewCleanupFailure')
    console.log(JSON.stringify([idle, sampleSoakMetrics(), sampleSoakMetrics()]))
  `], { encoding: 'utf8', env: { ...process.env, COLTEX_SOAK_METRICS: '1' } })
  assert.equal(probe.status, 0, probe.stderr)
  assert.deepEqual(JSON.parse(probe.stdout).map(healthySoakCounters), [true, false, true])
})

test('dual validation checks all four images before and after the fixture', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dual-evidence-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  for (const name of ['matrix.mjs', 'verify.mjs', 'expected.json', 'soak-evidence.ts']) {
    await fs.copyFile(new URL((name.endsWith('.ts') ? '' : 'dual/') + name, source), path.join(dir, name))
  }
  const stage = path.join(dir, 'stage')
  await fs.mkdir(stage)
  const write = (file: string, body: string) => fs.writeFile(path.join(stage, file), body)
  const names: string[] = JSON.parse(await fs.readFile(path.join(dir, 'expected.json'), 'utf8')).permissions
  assert.equal(names.length, new Set(names).size)
  const checks = names.map(name => ({ name, ok: true }))
  const services = ['server', 'compiler', 'postgres', 'valkey']
  const ids = services.map((_, i) => 'sha256:' + String(i).repeat(64))
  const env = { ...process.env, CT_ROLE: 'large', CT_LARGE_HOST: 'fixture.test', ...Object.fromEntries(services.map((s, i) => ['CT_' + s.toUpperCase() + '_ID', ids[i]])) }
  const images = services.map((s, i) => s + ' ' + ids[i] + ' running 0')
  const revision = 'a'.repeat(40)
  const boot = '12345678-1234-1234-1234-123456789abc'
  await fs.writeFile(path.join(dir, 'revision'), revision)
  await fs.writeFile(path.join(dir, 'verify.mjs'), (await fs.readFile(path.join(dir, 'verify.mjs'), 'utf8')).replace('CANDIDATE_REVISION', revision))
  const evidence = {
    revision, boot, 'boot-end': boot, 'images.pinned': ids.join('\n'),
    plan: 'large permissions host 4 8 auto 0 0 fixture.test',
    start: '2026-01-01T00:00:00Z', end: '2026-01-01T00:01:00Z', 'exit-code': '0',
  }
  for (const [name, value] of Object.entries(evidence)) if (!['end', 'exit-code'].includes(name)) await write(name, value)
  const verify = (online = true) => spawnSync(process.execPath, ['verify.mjs', stage, 'permissions', 'fixture', '0', '0', 'permissions', ...(online ? ['--running'] : [])], {
    env, cwd: dir, encoding: 'utf8',
  })
  await write('host.log', '2026-01-01T00:00:00Z oom_kill:0 runFreeKiB:9000000\n')
  await write('queue-state', ids[3] + ' 0 running')
  await write('persistence', 'appendfsync\nalways\n')
  await write('result.json', JSON.stringify({ ok: true, checks }))
  await write('runtime-images', [...images, ...images].join('\n'))
  const good = verify()
  assert.equal(good.status, 0, good.stderr)
  assert.notEqual(verify(false).status, 0)
  await write('exit-code', '0')
  await write('end', evidence.end)
  for (const key of ['exit-code', 'boot', 'boot-end', 'revision', 'images.pinned', 'plan', 'end'] as const) {
    await fs.unlink(path.join(stage, key))
    assert.notEqual(verify(false).status, 0, 'missing ' + key)
    await write(key, key === 'exit-code' ? '1' : key === 'revision' ? 'b'.repeat(40) : key === 'boot-end' ? boot.replace('1', '2') : 'wrong')
    assert.notEqual(verify(false).status, 0, 'incorrect ' + key)
    await write(key, evidence[key])
  }
  for (let i = 0; i < 2; i++) {
    const final = verify(false)
    assert.equal(final.status, 0, final.stderr)
  }
  await fs.writeFile(path.join(dir, 'revision'), 'c'.repeat(40))
  assert.notEqual(verify(false).status, 0)
  await fs.writeFile(path.join(dir, 'revision'), revision)
  await write('summary.json', '{}')
  assert.notEqual(verify(false).status, 0)
  // Remove the exclusive-create output, so later failures must be real.
  await fs.unlink(path.join(stage, 'summary.json'))
  assert.notEqual(verify(false).status, 0)
  for (const i of [0, 1, 2, 3, 6, 7]) {
    const wrong = [...images, ...images]
    wrong[i] = wrong[i]!.replace(ids[i % 4]!, 'sha256:' + 'f'.repeat(64))
    await write('runtime-images', wrong.join('\n'))
    assert.notEqual(verify().status, 0)
  }
  await write('runtime-images', [...images, ...images].join('\n'))
  await write('result.json', JSON.stringify({ ok: true, checks: checks.slice(1) }))
  assert.notEqual(verify().status, 0)
})
