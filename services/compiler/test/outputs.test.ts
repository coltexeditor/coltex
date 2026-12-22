import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'
import { collectOutputs, outputTimes } from '../src/outputs.ts'

async function fixture(t: TestContext) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'outputs-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const dest = path.join(dir, 'build')
  await fs.mkdir(dest)
  const write = (name: string, text = name) => fs.writeFile(path.join(dir, name), text)
  return { dir, dest, write }
}

test('a cached build includes only files still used, never the recorder, arbitrary files or links', async t => {
  const { dir, dest, write } = await fixture(t)
  for (const name of ['output.pdf', 'output.aux', 'output.bbl', 'output.blg', 'output.toc', 'private.tex']) await write(name)
  await write('output.fls', `INPUT ./output.bbl\nOUTPUT ${dir}/output.aux\nOUTPUT output.lot\nINPUT private.tex\nINPUT chapters/output.toc\n`)
  const before = await outputTimes(dir)
  await fs.symlink('private.tex', path.join(dir, 'output.lof'))
  await write('output.lot')
  const files = await collectOutputs(dir, dest, before, true)
  assert.deepEqual(files.sort(), ['output.aux', 'output.bbl', 'output.blg', 'output.lot', 'output.pdf'])
  assert.deepEqual((await fs.readdir(dest)).sort(), files)
  await write('output.bbl', 'next build')
  assert.equal(await fs.readFile(path.join(dest, 'output.bbl'), 'utf8'), 'output.bbl')
})

test('a forced build can regenerate a previous bibliography and index before TeX runs', async t => {
  const { dir, dest, write } = await fixture(t)
  const before = await outputTimes(dir)
  for (const ext of ['bbl', 'blg', 'ind', 'ilg', 'log', 'aux']) await write(`output.${ext}`)
  await write('output.fls', 'OUTPUT output.log\nOUTPUT output.aux\n')
  assert.deepEqual(await collectOutputs(dir, dest, before, false), ['output.aux', 'output.log'])
})

test('a failed build keeps new diagnostics but not an old PDF, bibliography or BibTeX log', async t => {
  const { dir, dest, write } = await fixture(t)
  for (const name of ['output.pdf', 'output.bbl', 'output.blg']) await write(name)
  await write('output.fls', 'INPUT output.bbl\n')
  const before = await outputTimes(dir)
  await write('output.log')
  assert.deepEqual(await collectOutputs(dir, dest, before, false), ['output.log'])
})
