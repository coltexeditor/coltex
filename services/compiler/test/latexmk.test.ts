import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { renderPage } from '../src/page.ts'
import { isolated, ownWorkDir, projectUser, shareBuild } from '../src/sandbox.ts'
import { compileMessage, runLatexmk } from '../src/latexmk.ts'
import { collectOutputs, outputTimes } from '../src/outputs.ts'

// Needs TeX Live: runs in the compiler image, skipped elsewhere.
const hasLatexmk = (() => {
  try {
    execFileSync('latexmk', ['-v'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
})()

const MAIN = String.raw`\documentclass{article}
\begin{document}
Hello. \input{data.bar}
\end{document}
`

async function project(files: Record<string, string>): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'latexmk-'))
  for (const [name, content] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(dir, name)), { recursive: true })
    await fs.writeFile(path.join(dir, name), content)
  }
  return dir
}

test('outputs stay in the build directory whatever latexmkrc says', { skip: !hasLatexmk }, async () => {
  const dir = await project({
    'main.tex': MAIN,
    'data.foo': 'from the custom rule\n',
    // As written by LaTeX Workshop users, with a rule of their own that must keep working.
    latexmkrc: [
      "$out_dir = 'build'; $aux_dir = 'build';",
      "add_cus_dep('foo', 'bar', 0, 'foo2bar');",
      'sub foo2bar { system("cp \\"$_[0].foo\\" \\"$_[0].bar\\""); }',
    ].join('\n'),
    // Uploaded with the project: latexmk must not take it for an up-to-date build.
    'build/output.pdf': 'stale',
  })
  const future = new Date(Date.now() + 365 * 86_400_000)
  await fs.utimes(path.join(dir, 'build/output.pdf'), future, future)

  const run = await runLatexmk(dir, 'main.tex', 'pdflatex', 60_000)
  assert.equal(run.exitCode, 0, run.output)
  assert.doesNotMatch(run.output, /Nothing to do/)
  for (const name of ['output.pdf', 'output.log', 'output.synctex.gz']) await fs.access(path.join(dir, name))
  assert.equal(await fs.readFile(path.join(dir, 'build/output.pdf'), 'utf8'), 'stale')
  assert.match(execFileSync('pdftotext', [path.join(dir, 'output.pdf'), '-'], { encoding: 'utf8' }), /from the custom rule/)
  await fs.rm(dir, { recursive: true, force: true })
})

test('BibTeX outputs survive incremental builds but disappear when the bibliography is removed', { skip: !hasLatexmk }, async t => {
  const dir = await project({
    'main.tex': MAIN.replace('\\input{data.bar}', String.raw`\cite{work}\bibliographystyle{plain}\bibliography{refs}`),
    'refs.bib': '@book{work, author={Ada Author}, title={A Book}, publisher={Press}, year={2026}}',
  })
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const build = async () => {
    const before = await outputTimes(dir)
    const run = await runLatexmk(dir, 'main.tex', 'pdflatex', 60_000)
    assert.equal(run.exitCode, 0, run.output)
    const dest = await fs.mkdtemp(path.join(dir, 'build-'))
    return { files: await collectOutputs(dir, dest, before, true), dest }
  }
  for (const { files, dest } of [await build(), await build()]) {
    for (const name of ['output.bbl', 'output.aux', 'output.blg']) assert.ok(files.includes(name), name)
    const bbl = await fs.readFile(path.join(dest, 'output.bbl'), 'utf8')
    assert.ok(bbl.includes('\\bibitem{work}'))
    assert.equal(bbl, await fs.readFile(path.join(dir, 'output.bbl'), 'utf8'))
  }
  await fs.writeFile(path.join(dir, 'main.tex'), MAIN.replace('\\input{data.bar}', 'No bibliography.'))
  const { files } = await build()
  assert.ok(files.includes('output.aux'))
  assert.ok(!files.includes('output.bbl'))
  assert.ok(!files.includes('output.blg'))
})

test('projects without a latexmkrc build as before', { skip: !hasLatexmk }, async t => {
  const dir = await project({ 'main.tex': MAIN.replace(String.raw` \input{data.bar}`, ''), 'sub/x.tex': '' })
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const run = await runLatexmk(dir, 'main.tex', 'pdflatex', 60_000)
  assert.equal(run.exitCode, 0, run.output)
  for (const name of ['output.pdf', 'output.log', 'output.synctex.gz']) await fs.access(path.join(dir, name))

  await t.test('concurrent previews share the page count until the build is pruned', async () => {
    const build = path.join(dir, 'project', 'test-build')
    await fs.mkdir(build, { recursive: true })
    await fs.copyFile(path.join(dir, 'output.pdf'), path.join(build, 'output.pdf'))
    if (isolated) {
      await fs.chmod(dir, 0o711)
      await shareBuild(build, projectUser('project'))
    }
    const preview = (page: number) => renderPage({ projectId: 'project', buildId: 'test-build', page, dpi: 72 }, { outputsDir: dir })
    const [first, pastEnd] = await Promise.all([preview(1), preview(2)])
    assert.equal(first.pages, 1)
    assert.equal(first.png?.toString('ascii', 1, 4), 'PNG')
    assert.deepEqual(pastEnd, { pages: 1, png: null })
    await fs.rm(build, { recursive: true })
    assert.deepEqual(await preview(1), { pages: 0, png: null })
  })
})

test('Biber uses private writable locks with an immutable cache, including on incremental builds', { skip: !hasLatexmk }, async t => {
  const dir = await project({
    'main.tex': String.raw`\documentclass{article}
\usepackage[backend=biber]{biblatex}
\addbibresource{refs.bib}
\begin{document}
\cite{first,second}
\printbibliography
\end{document}`,
    'refs.bib': '@book{first, author={Ada Author}, title={FirstProof}, year={2025}}\n@book{second, author={Ben Book}, title={SecondProof}, year={2026}}',
  })
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const user = projectUser(path.basename(dir))
  await fs.symlink('/opt/biber-par', path.join(dir, '.par'))
  await ownWorkDir(dir, user)
  for (const round of ['cold', 'cached', 'changed']) {
    if (round === 'changed') {
      const bib = path.join(dir, 'refs.bib')
      await fs.writeFile(bib, (await fs.readFile(bib, 'utf8')).replace('FirstProof', 'UpdatedProof'))
    }
    const before = await outputTimes(dir)
    const run = await runLatexmk(dir, 'main.tex', 'pdflatex', 60_000, { user })
    assert.equal(run.exitCode, 0, run.output)
    const dest = await fs.mkdtemp(path.join(dir, 'build-'))
    const files = await collectOutputs(dir, dest, before, true)
    for (const name of ['output.pdf', 'output.blg', 'output.bbl']) assert.ok(files.includes(name), round + ': ' + name)
    const bibliography = await fs.readFile(path.join(dest, 'output.bbl'), 'utf8')
    assert.match(bibliography, /\\entry\{first\}/)
    assert.match(bibliography, /\\entry\{second\}/)
    assert.match(await fs.readFile(path.join(dest, 'output.blg'), 'utf8'), /This is Biber/)
    const pdf = execFileSync('pdftotext', [path.join(dest, 'output.pdf'), '-'], { encoding: 'utf8' })
    assert.ok(pdf.includes(round === 'changed' ? 'UpdatedProof' : 'FirstProof'), pdf)
    assert.ok(pdf.includes('SecondProof'), pdf)
    assert.equal((await fs.readdir(dir)).some(name => name.startsWith('.coltex-par-')), false)
  }
})

test('failed tool diagnostics survive a TeX log and later output, without polluting successful builds', () => {
  const run = {
    exitCode: 30, timedOut: false, output: 'warnings\n'.repeat(2000),
    stderr: "can't open /work/doc/.par/inc.lock: Read-only file system at /loader/PAR.pm line 693.\n",
  }
  const message = compileMessage(run, 'failure', 5000, true, '/work/doc')!
  assert.match(message, /Biber: .*inc\.lock.*Read-only/)
  assert.ok(!message.includes('/work/doc'))
  assert.equal(compileMessage(run, 'timeout', 5000, true, '/work/doc'), 'Compile exceeded 5s and was stopped')
  assert.equal(compileMessage(run, 'success', 5000, true, '/work/doc'), undefined)
  assert.equal(compileMessage({ ...run, stderr: 'Collected error summary (may duplicate other messages):\n  pdflatex: gave an error' }, 'failure', 5000, true, '/work/doc'), undefined)
  assert.equal(compileMessage({ ...run, stderr: '' }, 'failure', 5000, false, '/work/doc')!.length, 2000)
})

test('a failed backend can leave output.log without output.blg', { skip: !hasLatexmk }, async t => {
  const dir = await project({
    'main.tex': '\\documentclass{article}\n\\usepackage[backend=biber]{biblatex}\n\\addbibresource{refs.bib}\n\\begin{document}\\cite{a}\\printbibliography\\end{document}',
    'refs.bib': '@book{a, title={One},year={2026}}',
    latexmkrc: "$biber = 'sh failed-backend.sh %O %S';",
    'failed-backend.sh': 'echo "Biber failed to open inc.lock: Read-only file system" >&2\nexit 30\n',
  })
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const user = projectUser(path.basename(dir))
  await ownWorkDir(dir, user)
  const run = await runLatexmk(dir, 'main.tex', 'pdflatex', 60_000, { user })
  assert.notEqual(run.exitCode, 0)
  await fs.access(path.join(dir, 'output.log'))
  await assert.rejects(fs.access(path.join(dir, 'output.blg')), { code: 'ENOENT' })
  assert.match(compileMessage(run, 'failure', 60_000, true, dir) ?? '', /^Biber failed to open inc\.lock.*Read-only/)
})
