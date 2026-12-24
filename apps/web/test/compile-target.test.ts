import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Text } from '@codemirror/state'
import { CompileTargets } from '../src/lib/compile-target.ts'

test('compile targets follow nested includes, standalone sources and relative directives', () => {
  const index = new CompileTargets()
  const paths = ['main.tex', 'paper.tex', 'section/a.tex', 'section/b.tex']
  const target = (path: string) => index.resolve(path, 'main.tex', paths)
  index.update('main.tex', '\\documentclass{book}\n% \\input{section/a}')
  index.update('paper.tex', '\\documentclass{article}\\include{section/a}')
  index.update('section/a.tex', '\\input{b}')
  index.update('section/b.tex', '% \\documentclass{article}\n\\input{a}')
  assert.equal(target('paper.tex'), 'paper.tex')
  assert.equal(target('section/b.tex'), 'paper.tex')
  assert.equal(target('refs.bib'), 'main.tex')
  index.update('main.tex', '\\documentclass{book}\\input{section/b.tex}')
  assert.equal(target('section/a.tex'), 'main.tex')
  index.update('section/a.tex', '% !TeX root = ../paper.tex\n\\documentclass{article}')
  assert.equal(target('section/a.tex'), 'paper.tex')
  index.update('paper.tex', '% !TeX root = section/a.tex')
  assert.equal(target('section/a.tex'), 'section/a.tex')
  index.update('section/a.tex', '% !TeX root = ../../main.tex')
  assert.equal(target('section/a.tex'), 'main.tex')
})

test('unowned fragments use Main, longer commands are ignored and broken directives fall back to the owner', () => {
  const index = new CompileTargets()
  const paths = ['main.tex', 'paper.tex', 'graphics.tex']
  const target = () => index.resolve('graphics.tex', 'main.tex', paths)
  index.update('main.tex', '\\documentclass{book}\\includegraphics{cover}')
  index.update('paper.tex', '\\documentclass{article}')
  index.update('graphics.tex', 'A chapter')
  assert.equal(target(), 'main.tex')
  index.update('paper.tex', '\\documentclass{article}\\input graphics')
  assert.equal(target(), 'paper.tex')
  index.update('graphics.tex', '% !TeX root = /main.tex')
  assert.equal(target(), 'paper.tex')
  index.update('graphics.tex', '% !TeX root = missing.tex')
  assert.equal(target(), 'paper.tex')
})

test('candidates exclude fragments and examples, update with edits and prefer the default among owners', () => {
  const index = new CompileTargets()
  const paths = ['zz.tex', 'chapter.tex', 'part.tex', 'aa.tex', 'main.tex', 'dir/b.ltx']
  for (const p of ['zz.tex', 'aa.tex', 'dir/b.ltx']) index.update(p, '\\documentclass{article}\\input{part}')
  index.update('main.tex', '\\input{preamble}\\begin{document}\\end{document}')
  index.update('part.tex', '\\include{chapter}')
  index.update('chapter.tex', '% \\documentclass{ignored}\n\\begin{verbatim}\\documentclass{example}\\end{verbatim}')
  assert.deepEqual(index.candidates(paths), ['main.tex', 'aa.tex', 'zz.tex', 'dir/b.ltx'])
  assert.equal(index.resolve('chapter.tex', 'main.tex', paths), 'aa.tex')
  assert.equal(index.resolve('chapter.tex', 'main.tex', paths.toReversed()), 'aa.tex')
  assert.equal(index.resolve('chapter.tex', 'zz.tex', paths), 'zz.tex')
  index.update('main.tex', '\\documentclass{book}\\input{part}')
  assert.equal(index.resolve('chapter.tex', 'main.tex', paths), 'main.tex')
  index.update('chapter.tex', '% !TeX root = zz.tex')
  assert.equal(index.resolve('chapter.tex', 'main.tex', paths), 'zz.tex')
  assert.equal(index.resolve('chapter.tex', 'aa.tex', paths, false), 'aa.tex')
  assert.equal(index.resolve('zz.tex', 'aa.tex', paths, false), 'aa.tex')
  index.update('part.tex', '\\documentclass{article}')
  assert.ok(index.candidates(paths).includes('part.tex'))
  index.remove('part.tex')
  assert.ok(!index.candidates(paths).includes('part.tex'))
})

test('a project containing only fragments has no suggested main file', () => {
  const index = new CompileTargets()
  index.update('main.tex', '\\section{Introduction}')
  assert.deepEqual(index.candidates(['main.tex']), [])
  assert.equal(index.resolve('main.tex', 'main.tex', ['main.tex']), undefined)
})


test('immediate target reads do not consume the next UI notification', () => {
  const index = new CompileTargets()
  const paths = ['main.tex', 'other.tex']
  for (const path of paths) index.update(path, '\\documentclass{article}')
  assert.equal(index.sync(), true)
  index.update('main.tex', '% !TeX root = other.tex\n\\documentclass{article}')
  assert.equal(index.resolve('main.tex', 'main.tex', paths), 'other.tex')
  assert.equal(index.sync(), true)
  assert.equal(index.sync(), false)
  index.update('main.tex', 'fragment')
  assert.deepEqual(index.candidates(paths), ['other.tex'])
  index.update('main.tex', 'more prose')
  assert.equal(index.sync(), true)
  assert.equal(index.sync(), false)
})

test('depends on immutable Text snapshots and sync reports only target changes', () => {
  const index = new CompileTargets()
  const paths = ['main.tex', 'chapter.tex']
  index.update('main.tex', Text.of(['\\documentclass{article}', '\\input{chapter}']))
  assert.equal(index.sync(), true)
  assert.equal(index.resolve('chapter.tex', 'main.tex', paths), 'main.tex')
  // An ordinary prose edit parses to the same target shape.
  index.update('main.tex', Text.of(['\\documentclass{article}', '\\input{chapter}', 'Some new prose.']))
  assert.equal(index.sync(), false)
  assert.equal(index.resolve('chapter.tex', 'main.tex', paths), 'main.tex')
  // A new magic root or input changes the graph.
  index.update('chapter.tex', Text.of(['% !TeX root = main.tex']))
  assert.equal(index.sync(), true)
  assert.equal(index.resolve('chapter.tex', 'main.tex', paths), 'main.tex')
  index.update('main.tex', Text.of(['\\documentclass{article}', '\\input{other}']))
  assert.equal(index.sync(), true)
  assert.equal(index.resolve('chapter.tex', 'main.tex', paths), 'main.tex')
})

test('the project wrapper keeps its options when opening the body or shared chapters', () => {
  const index = new CompileTargets()
  const paths = ['blind.tex', 'paper.tex', 'chapter.tex', 'other.tex', 'inner.tex']
  index.update('blind.tex', '\\def\\blind{1}\\input{inner}')
  index.update('inner.tex', '\\input paper.tex')
  index.update('paper.tex', '\\documentclass{article}\\input{chapter}')
  index.update('chapter.tex', 'Shared')
  index.update('other.tex', '\\documentclass{article}\\input{chapter}')
  assert.deepEqual(index.candidates(paths), ['blind.tex', 'other.tex', 'paper.tex'])
  for (const active of paths.filter(p => p !== 'other.tex')) {
    assert.equal(index.resolve(active, 'blind.tex', paths), 'blind.tex')
  }
  assert.equal(index.resolve('other.tex', 'blind.tex', paths), 'other.tex')
  index.update('chapter.tex', '% !TeX root = other.tex')
  assert.equal(index.resolve('chapter.tex', 'blind.tex', paths), 'other.tex')
  assert.equal(index.resolve('chapter.tex', 'blind.tex', paths, false), 'blind.tex')
  index.update('inner.tex', '\\include{paper}')
  assert.ok(!index.candidates(paths).includes('blind.tex'))
})

test('opaque inputs require a real file, and explicit pins survive incomplete source detection', () => {
  const index = new CompileTargets()
  const paths = ['sub/main.tex', 'sub/paper.inc', 'other.tex']
  index.update('sub/main.tex', '\\input{paper.inc}')
  index.update('other.tex', '\\documentclass{article}')
  assert.equal(index.resolve('sub/main.tex', 'sub/main.tex', paths), 'sub/main.tex')
  assert.deepEqual(index.candidates(paths.filter(p => !p.endsWith('.inc'))), ['other.tex'])
  index.update('sub/main.tex', '\\buildpaper')
  assert.equal(index.resolve('other.tex', 'sub/main.tex', paths, false), 'sub/main.tex')
  assert.equal(index.resolve('other.tex', 'gone.tex', paths, false), 'other.tex')
  assert.equal(index.resolve('other.tex', 'sub/paper.inc', paths, false), 'other.tex')
})

test('cyclic input fragments, comments and example code do not create wrapper roots', () => {
  const index = new CompileTargets()
  const paths = ['main.tex', 'a.tex', 'b.tex', 'body.tex']
  index.update('body.tex', '\\documentclass{article}')
  index.update('main.tex', '% \\input{body}\n\\begin{verbatim}\\input{body}\\end{verbatim}\\input{a}')
  index.update('a.tex', '\\input{b}')
  index.update('b.tex', '\\input{a}')
  assert.deepEqual(index.candidates(paths), ['body.tex'])
})
