import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { syncProject } from '../../../services/compiler/src/sync.ts'
const med = (xs: number[]) => [...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)]
const round = (n: number) => Math.round(n * 100) / 100
async function makeSrc(root: string, count: number) {
  const dir = path.join(root, `src-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  await fs.mkdir(dir, { recursive: true })
  for (let i = 0; i < count; i++) {
    const rel = `d${i % 20}/sub${i % 5}/f${i}.tex`
    const full = path.join(dir, rel)
    await fs.mkdir(path.dirname(full), { recursive: true })
    await fs.writeFile(full, `\\section{F${i}}\n${'content '.repeat(80)}\n`)
  }
  return dir
}
const results: Record<string, unknown> = {}
for (const count of [100, 500, 1000]) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'coltex-sync-'))
  try {
    const cold: number[] = [], nochange: number[] = [], onechange: number[] = [], del: number[] = []
    for (let run = 0; run < 5; run++) {
      const src = await makeSrc(root, count)
      const work = path.join(root, `work-${run}`)
      let t = performance.now(); await syncProject(src, work); cold.push(performance.now() - t)
      t = performance.now(); await syncProject(src, work); nochange.push(performance.now() - t)
      // change one file keeping size identical
      const f = path.join(src, 'd0/sub0/f0.tex')
      const body = await fs.readFile(f, 'utf8')
      const changed = body.replace('F0', 'F9')
      assert.notEqual(body, changed)
      await fs.writeFile(f, changed)
      t = performance.now(); await syncProject(src, work); onechange.push(performance.now() - t)
      assert.equal(await fs.readFile(path.join(work, 'd0/sub0/f0.tex'), 'utf8'), changed)
      // delete 10 files and add one
      const removed = Array.from({ length: 10 }, (_, i) => i + 1).map(i => `d${i % 20}/sub${i % 5}/f${i}.tex`)
      for (const rel of removed) await fs.unlink(path.join(src, rel))
      await fs.writeFile(path.join(src, 'd0/sub0/added.tex'), 'added')
      t = performance.now(); await syncProject(src, work); del.push(performance.now() - t)
      for (const rel of removed) await assert.rejects(fs.access(path.join(work, rel)), { code: 'ENOENT' })
      assert.equal(await fs.readFile(path.join(work, 'd0/sub0/added.tex'), 'utf8'), 'added')
    }
    results[String(count)] = { cold: round(med(cold)), nochange: round(med(nochange)), oneChange: round(med(onechange)), delete10Add1: round(med(del)) }
  } finally { await fs.rm(root, { recursive: true, force: true }) }
}
console.log(JSON.stringify(results, null, 2))
