import fs from 'node:fs/promises'
import path from 'node:path'
import type { Engine } from '@coltex/shared'
import { childEnv, isolated, runProcess, type RunResult, type User } from './sandbox.ts'

const ENGINE_FLAG: Record<Engine, string> = {
  pdflatex: '-pdf',
  xelatex: '-pdfxe',
  lualatex: '-pdflua',
}

export type { RunResult }

/** Draft mode as in Overleaf: graphics are drawn as boxes, so pages build faster. */
const DRAFT_PRETEX = String.raw`\PassOptionsToPackage{draft}{graphicx}\PassOptionsToPackage{draft}{graphics}`

/** `force` reruns everything (-g): latexmk doesn't notice when only its own options changed. */
export type LatexmkOptions = {
  draft?: boolean
  stopOnFirstError?: boolean
  force?: boolean
  /** The project's own user (see sandbox.ts). */
  user?: User
}

/**
 * Run latexmk in `cwd`. Outputs are named `output.*` via -jobname so artifact
 * names do not depend on the root file. Shell escape stays at TeX Live's
 * default restricted mode.
 */
export async function runLatexmk(
  cwd: string,
  rootFile: string,
  engine: Engine,
  timeoutMs: number,
  options: LatexmkOptions = {},
): Promise<RunResult> {
  const args = [
    ENGINE_FLAG[engine],
    '-f',
    ...(options.force ? ['-g'] : []),
    '-interaction=nonstopmode',
    '-file-line-error',
    '-synctex=1',
    // The final pass records which cached auxiliary files the document still uses.
    '-recorder',
    '-jobname=output',
    // Here, whatever a project's latexmkrc says ($out_dir = 'build' from VS Code's LaTeX
    // Workshop): the command line is read after the rc files, and the worker looks here.
    '-outdir=.',
    '-auxdir=.',
    // Passed to the engine before the root file; latexmk reruns when it changes.
    ...(options.draft ? [`-usepretex=${DRAFT_PRETEX}`] : []),
    // latexmk passes this on to the engine: stop at the first error (no PDF then).
    ...(options.stopOnFirstError ? ['-halt-on-error'] : []),
    rootFile,
  ]
  // Never reuse a legacy .par symlink or a cache supplied by a project.
  // The work volume allows execution even when /tmp is mounted noexec.
  await using tmp = await fs.mkdtempDisposable(path.join(cwd, '.coltex-par-'))
  if (isolated && options.user) await fs.chown(tmp.path, options.user.uid, options.user.gid)
  const env = childEnv({ HOME: cwd, TEXMFVAR: path.join(cwd, '.texmf-var'), PAR_GLOBAL_TMPDIR: tmp.path })
  if (await fs.access('/opt/biber-par').then(() => true, () => false)) {
    env.PATH = path.join(import.meta.dirname, '../bin') + path.delimiter + env.PATH
  }
  return await runProcess('latexmk', args, { cwd, env, user: options.user, timeoutMs })
}

/** latexmk may keep going after a backend fails. Its final TeX log can
 * contain only unresolved citations, even when the backend never started. */
export function compileMessage(
  run: RunResult, status: 'success' | 'failure' | 'timeout', timeoutMs: number, hasLog: boolean, cwd: string,
): string | undefined {
  if (status === 'timeout') return 'Compile exceeded ' + timeoutMs / 1000 + 's and was stopped'
  if (status === 'success') return
  const clean = (s: string) => s.replaceAll(cwd + '/', '').replace(/\x1b\[[0-9;]*m/g, '').trim()
  const stderr = clean(run.stderr)
  const output = clean(run.output)
  const lines = [...stderr.split('\n'), ...output.split('\n')]
  const cause = lines.find(line => /inc\.lock|\/PAR\.pm|custom Perl interpreter/i.test(line))
    ?? lines.find(line => /\bbiber\b.*(?:error|failed|not found|denied)|(?:error|failed|can't exec).*\bbiber\b/i.test(line))
  if (cause) return (/^\s*biber\b/i.test(cause) ? cause.trim() : 'Biber: ' + cause.trim()).slice(0, 2000)
  if (!hasLog) return output.slice(-2000) || undefined
  // Preserve actionable errors from external tools without repeating
  // latexmk's standard summary for ordinary TeX diagnostics.
  const errors = stderr.split('\n').filter(line =>
    /(?:can't (?:open|exec)|not found|permission denied|read-only file system|no space left|failed to (?:start|run|open))/i.test(line))
  return errors.join('\n').slice(-2000) || undefined
}
