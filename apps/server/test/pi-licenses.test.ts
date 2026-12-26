import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { test } from 'node:test'
import { piLicense } from '../scripts/pi-licenses.ts'

test('Pi packaging covers the bundled and downloadable releases and fails closed on unknown licenses', async () => {
  const read = (file: string) => fs.readFile(new URL(file, import.meta.url), 'utf8')
  const versions = JSON.parse(await read('../scripts/pi-versions.json'))
  const { dependencies } = JSON.parse(await read('../package.json'))
  const current = dependencies['@earendil-works/pi-ai']
  assert.equal(current, '1.2.0')
  assert.equal(dependencies['@earendil-works/pi-agent-core'], current)
  assert.equal(dependencies['@earendil-works/pi-schema'], undefined)
  assert.deepEqual(versions, ['1.12.0', '1.11.0'])
  assert.equal(new Set([current, ...versions]).size, versions.length + 1)
  for (const v of [...versions, current]) {
    const name = await piLicense(v, true)
    const text = await read('../../../licenses/' + name)
    assert.match(text, +v.split('.')[1] < 7 ? /Mario Zechner/ : /Earendil Inc/)
    assert.match(text, /Permission is hereby granted/)
  }
  const known = await read('../../../licenses/pi-earendil-MIT.txt')
  await assert.rejects(piLicense('9.9.9', true), /offline/)
  await assert.rejects(piLicense('9.9.9', false, async () => new Response('new terms')), /changed/)
  await assert.rejects(piLicense('9.9.9', false, async () => new Response('', { status: 404 })), /Cannot verify/)
  assert.equal(await piLicense('9.9.9', false, async url => {
    assert.equal(url, 'https://raw.githubusercontent.com/earendil-works/pi/v9.9.9/LICENSE')
    return new Response(known)
  }), 'pi-earendil-MIT.txt')
})
