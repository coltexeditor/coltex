import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { syncProject } from '../src/sync.ts'

async function tree(dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  const walk = async (current: string, prefix = '') => {
    for (const e of await fs.readdir(current, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${e.name}` : e.name
      if (e.isDirectory()) await walk(path.join(current, e.name), rel)
      else out[rel] = await fs.readFile(path.join(current, e.name), 'utf8')
    }
  }
  await walk(dir)
  return out
}

test('sync copies nested sources, keeps intermediates, skips temp files and updates changes/deletions', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'coltex-sync-test-'))
  try {
    const src = path.join(root, 'src')
    const work = path.join(root, 'work')
    await fs.mkdir(path.join(src, 'ch/sub'), { recursive: true })
    await fs.writeFile(path.join(src, 'main.tex'), 'one')
    await fs.writeFile(path.join(src, 'ch/sub/a.tex'), 'A')
    await fs.writeFile(path.join(src, 'ch/skip.coltex-tmp'), 'tmp')
    await syncProject(src, work)
    let copied = await tree(work)
    assert.equal(copied['main.tex'], 'one')
    assert.equal(copied['ch/sub/a.tex'], 'A')
    assert.equal(copied['ch/skip.coltex-tmp'], undefined)
    const manifestPath = path.join(work, '.coltex-manifest.json')
    const manifest1 = JSON.parse(await fs.readFile(manifestPath, 'utf8'))
    assert.deepEqual(Object.keys(manifest1).sort(), ['ch/sub/a.tex', 'main.tex'])

    // Intermediate files made by a build stay, and unchanged sync leaves manifest intact.
    await fs.writeFile(path.join(work, 'main.aux'), 'aux')
    const mtime1 = (await fs.stat(manifestPath)).mtimeMs
    await new Promise(r => setTimeout(r, 20))
    await syncProject(src, work)
    assert.equal((await fs.stat(manifestPath)).mtimeMs, mtime1)
    assert.equal(await fs.readFile(path.join(work, 'main.aux'), 'utf8'), 'aux')

    // Same-size rewrite, add and delete are mirrored; manifest is rewritten.
    await fs.writeFile(path.join(src, 'main.tex'), 'TWO')
    await fs.rm(path.join(src, 'ch/sub/a.tex'))
    await fs.writeFile(path.join(src, 'new.tex'), 'N')
    await syncProject(src, work)
    copied = await tree(work)
    assert.equal(copied['main.tex'], 'TWO')
    assert.equal(copied['ch/sub/a.tex'], undefined)
    assert.equal(copied['new.tex'], 'N')
    assert.equal(copied['main.aux'], 'aux')
    assert.ok((await fs.stat(manifestPath)).mtimeMs > mtime1)
    assert.deepEqual(Object.keys(JSON.parse(await fs.readFile(manifestPath, 'utf8'))).sort(), ['main.tex', 'new.tex'])
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})

test('a failed copy propagates the error without writing the manifest', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'coltex-sync-fail-'))
  try {
    const src = path.join(root, 'src')
    const work = path.join(root, 'work')
    await fs.mkdir(src, { recursive: true })
    await fs.writeFile(path.join(src, 'a.tex'), 'original')
    await syncProject(src, work)
    const manifestPath = path.join(work, '.coltex-manifest.json')
    const before = await fs.readFile(manifestPath, 'utf8')

    // A directory in place of the changed destination makes copyFile fail.
    await fs.writeFile(path.join(src, 'a.tex'), 'changed')
    await fs.writeFile(path.join(src, 'z.tex'), 'new source')
    await fs.writeFile(path.join(work, 'main.aux'), 'intermediate')
    await fs.rm(path.join(work, 'a.tex'))
    await fs.mkdir(path.join(work, 'a.tex'))
    await assert.rejects(syncProject(src, work))
    assert.equal(await fs.readFile(manifestPath, 'utf8'), before)
    // A concurrent copy may have succeeded even though a.tex failed.
    await fs.rm(path.join(src, 'z.tex'))
    await fs.rmdir(path.join(work, 'a.tex'))
    await syncProject(src, work)
    assert.deepEqual(await tree(work), {
      'a.tex': 'changed',
      'main.aux': 'intermediate',
      '.coltex-manifest.json': await fs.readFile(manifestPath, 'utf8'),
    })
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})
