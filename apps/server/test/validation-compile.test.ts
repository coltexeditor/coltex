import assert from 'node:assert/strict'
import { test } from 'node:test'
import { newJar, valEnv, verifyCompile } from '../benchmarks/validation/lib.ts'

test('validation requires a successful build and the requested Biber entries', async t => {
  const env = valEnv()
  const files = new Map([['output.log', 'BIBER_OK']])
  const fetch = t.mock.method(globalThis, 'fetch', async (url: string) => {
    const name = url.slice((env.base + '/api/projects/p/builds/b/').length)
    return new Response(files.get(name), { status: files.has(name) ? 200 : 404 })
  })
  const verify = (count: number, status = 'success') => verifyCompile(env, newJar(), 'p', {
    ok: true, status: 200, body: { buildId: 'b', status }, elapsedMs: 1,
  }, 'BIBER_OK', count)
  assert.equal(await verify(0, 'failure'), false)
  assert.equal(fetch.mock.callCount(), 0)
  assert.equal(await verify(0), true)
  assert.equal(await verify(3), false)
  files.set('output.blg', 'INFO - This is Biber')
  files.set('output.bbl', Array.from({ length: 20 }, (_, i) => `\\entry{ref${i}}{article}{}`).join('\n'))
  assert.equal(await verify(20), true)
  files.set('output.bbl', files.get('output.bbl')!.replace('{ref19}', '{ref190}'))
  assert.equal(await verify(20), false)
  assert.equal(await verify(3), true)
  files.set('output.log', 'BIBER_OK\nLaTeX Warning: There were undefined references.')
  assert.equal(await verify(3), false)
  files.set('output.log', 'BIBER_OK')
  files.set('output.blg', 'INFO - This is Biber\nERROR - invalid data')
  assert.equal(await verify(3), false)
})
