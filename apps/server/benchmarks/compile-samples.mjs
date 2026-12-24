// Synthetic latexmk sample runner for an isolated compiler container/TeX install.
// Usage: node compile-samples.mjs [--root DIR] [--only article,math,bib,chinese,tikz] [--many 100,500,1000] [--engine auto|pdflatex|xelatex]
// Run inside an isolated docker container with --cpus/--memory for resource profiles;
// this measures latexmk directly, not the ColTex compile queue/worker.
import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const args = process.argv.slice(2)
const flag = name => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : undefined
}
const root = path.resolve(flag('root') ?? path.join(os.tmpdir(), `coltex-compile-bench-${Date.now()}`))
const only = flag('only')?.split(',').filter(Boolean)
const manyArg = flag('many')
const many = (manyArg === undefined ? (only ? '' : '100,500,1000') : manyArg).split(',').filter(Boolean).map(Number).filter(n => n > 0)
const parallel = Math.max(1, Number(flag('parallel') ?? 1) || 1)

function run(cmd, cmdArgs, cwd, timeout = 240_000) {
  return new Promise(resolve => {
    const started = performance.now()
    const child = spawn(cmd, cmdArgs, { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    const append = c => { output = (output + c.toString()).slice(-4000) }
    child.stdout.on('data', append)
    child.stderr.on('data', append)
    const timer = setTimeout(() => child.kill('SIGKILL'), timeout)
    child.on('error', err => { clearTimeout(timer); resolve({ code: null, ms: performance.now() - started, output: String(err) }) })
    child.on('close', code => { clearTimeout(timer); resolve({ code: code ?? 1, ms: performance.now() - started, output }) })
  })
}

function sample(id, engine, files) {
  return { id, engine, files }
}
const samples = [
  sample('article', 'pdflatex', {
    'main.tex': String.raw`\documentclass{article}
\usepackage[margin=1in]{geometry}
\begin{document}
\title{A Small Article}\author{Benchmark}\maketitle
\section{Introduction}
The quick brown fox jumps over the lazy dog. The quick brown fox jumps over the lazy dog. The quick brown fox jumps over the lazy dog.
\section{Discussion}
More text with \emph{emphasis}, \textbf{bold} and \texttt{monospace}. Here is a list:
\begin{itemize}\item one\item two\item three\end{itemize}
\end{document}
`,
  }),
  sample('math', 'pdflatex', {
    'main.tex': String.raw`\documentclass{article}
\usepackage{amsmath,amssymb,booktabs}
\begin{document}
\tableofcontents
\section{Equations}\label{sec:eq}
\begin{equation}\label{eq:one} \int_0^1 \frac{x^2+y^2}{1+x^2}\,dx = \frac{\pi}{4} \end{equation}
See equation~\eqref{eq:one} and Section~\ref{sec:eq}.
\section{Table}
\begin{tabular}{lrr}\toprule Name & A & B\\\midrule one & 1 & 2\\ two & 3 & 4\\\bottomrule\end{tabular}
\end{document}
`,
  }),
  sample('bib', 'pdflatex', {
    'main.tex': String.raw`\documentclass{article}
\begin{document}
A citation \cite{work}. Another \cite{book}.
\bibliographystyle{plain}\bibliography{refs}
\end{document}
`,
    'refs.bib': '@book{work, author={Ada Author}, title={A Book}, publisher={Press}, year={2026}}\n@article{book, author={Bob Writer}, title={An Article}, journal={Journal}, year={2025}}\n',
  }),
  sample('chinese', 'xelatex', {
    'main.tex': String.raw`\documentclass{ctexart}
\begin{document}
\section{中文标题}
这是一个用于测试中文排版、标点和数学公式的样本段落。$\alpha+\beta=\gamma$。
\end{document}
`,
  }),
  sample('tikz', 'pdflatex', {
    'main.tex': String.raw`\documentclass{article}
\usepackage{tikz}
\begin{document}
\begin{tikzpicture}
\foreach \x in {0,...,20} {
  \foreach \y in {0,...,20} {
    \fill[blue!\the\numexpr(\x+\y)*2\relax] (\x*0.3,\y*0.3) circle (0.08);
  }
}
\draw[thick] (0,0) sin (2,1) cos (4,0) sin (6,-1) cos (8,0);
\end{tikzpicture}
\end{document}
`,
  }),
]

const cpuUsec = async () => {
  const text = await fs.readFile('/sys/fs/cgroup/cpu.stat', 'utf8').catch(() => '')
  return Number(/usage_usec\s+(\d+)/.exec(text)?.[1] ?? 0)
}
const memoryPeak = async () => {
  const text = await fs.readFile('/sys/fs/cgroup/memory.peak', 'utf8').catch(() => '')
  return Number(text.trim()) || null
}

await fs.mkdir(root, { recursive: true })
const selected = samples.filter(s => !only || only.includes(s.id))
const jobs = []
for (const s of selected) {
  jobs.push(async () => {
    const dir = path.join(root, s.id)
    await fs.rm(dir, { recursive: true, force: true })
    await fs.mkdir(dir, { recursive: true })
    for (const [name, content] of Object.entries(s.files)) {
      await fs.mkdir(path.dirname(path.join(dir, name)), { recursive: true })
      await fs.writeFile(path.join(dir, name), content)
    }
    const cpu0 = await cpuUsec()
    const r = await run('latexmk', ['-pdf' + (s.engine === 'xelatex' ? 'xe' : s.engine === 'lualatex' ? 'lua' : ''), '-interaction=nonstopmode', '-file-line-error', '-outdir=.', '-auxdir=.', 'main.tex'], dir)
    const cpu = ((await cpuUsec()) - cpu0) / 1e6
    return { id: s.id, engine: s.engine, ms: Math.round(r.ms), cpuSeconds: Math.round(cpu * 100) / 100, code: r.code, ok: r.code === 0 && await fs.access(path.join(dir, 'main.pdf')).then(() => true, () => false) }
  })
}

// Projects with many small input files (cold, then no-change incremental).
for (const count of many) {
  jobs.push(async () => {
    const dir = path.join(root, `many-${count}`)
    await fs.rm(dir, { recursive: true, force: true })
    await fs.mkdir(path.join(dir, 'chapters'), { recursive: true })
    const inputs = []
    for (let i = 0; i < count; i++) {
      const rel = `chapters/ch${i}.tex`
      await fs.writeFile(path.join(dir, rel), `\\section{Section ${i}}\nSome text for chapter ${i} with $x_${i}^2$ and \\label{s:${i-1}}.\n`)
      inputs.push(`\\input{${rel}}`)
    }
    await fs.writeFile(path.join(dir, 'main.tex'), `\\documentclass{article}\n\\begin{document}\n${inputs.join('\n')}\n\\end{document}\n`)
    const build = async () => {
      const cpu0 = await cpuUsec()
      const r = await run('latexmk', ['-pdf', '-interaction=nonstopmode', '-file-line-error', '-outdir=.', '-auxdir=.', 'main.tex'], dir)
      const cpu = ((await cpuUsec()) - cpu0) / 1e6
      return { ms: Math.round(r.ms), cpuSeconds: Math.round(cpu * 100) / 100, code: r.code, ok: r.code === 0 && await fs.access(path.join(dir, 'main.pdf')).then(() => true, () => false), output: r.code ? r.output : undefined }
    }
    const cold = await build()
    const noChange = await build()
    await fs.writeFile(path.join(dir, 'chapters/ch0.tex'), `\\section{Changed}\nOne changed chapter.\n`)
    const oneChanged = await build()
    return { id: `many-${count}`, engine: 'pdflatex', cold, noChange, oneChanged }
  })
}

const results = new Array(jobs.length)
const batchStarted = performance.now()
let cursor = 0
const worker = async () => {
  while (cursor < jobs.length) {
    const index = cursor++
    results[index] = await jobs[index]()
  }
}
await Promise.all(Array.from({ length: Math.min(parallel, Math.max(1, jobs.length)) }, worker))
console.log(JSON.stringify({ root, node: process.version, platform: `${os.type()} ${os.arch()}`, cpus: os.availableParallelism(), parallel, wallMs: Math.round(performance.now() - batchStarted), memoryPeakBytes: await memoryPeak(), samples: results }, null, 2))
