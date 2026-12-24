import { parseTexSource, resolveTexPath, texGraph } from '@coltex/shared/tex-roots'
import { textSourceString, type TextSource } from './text-source.ts'

/** Reuse the editor's source cache. Opening a chapter never fetches the tree again. */
export class CompileTargets {
  private readonly entries = new Map<string, ReturnType<typeof parseTexSource>>()

  private readonly pending = new Map<string, TextSource>()
  // An immediate compile or tab switch can parse an edit before the UI timer runs.
  private unpublished = false
  private graph?: { paths: readonly string[] } & ReturnType<typeof texGraph>

  private read(path: string) {
    const source = this.pending.get(path)
    const previous = this.entries.get(path)
    if (source === undefined) return
    this.pending.delete(path)
    const next = parseTexSource(textSourceString(source))
    const changed = !previous || next.directive !== previous.directive || next.standalone !== previous.standalone ||
      next.inputs.length !== previous.inputs.length ||
      next.inputs.some((input, i) => input.name !== previous.inputs[i]!.name || input.direct !== previous.inputs[i]!.direct)
    if (changed) {
      this.graph = undefined
      this.unpublished = true
    }
    this.entries.set(path, next)
  }

  /** Report target changes since the last sync, including those already parsed by index(). */
  sync(): boolean {
    for (const path of this.pending.keys()) this.read(path)
    const changed = this.unpublished
    this.unpublished = false
    return changed
  }

  update(path: string, source: TextSource) {
    if (/\.(tex|ltx)$/i.test(path)) this.pending.set(path, source)
  }

  remove(path: string) {
    this.pending.delete(path)
    if (this.entries.delete(path)) this.unpublished = true
    this.graph = undefined
  }

  candidates(paths: readonly string[]): readonly string[] {
    return this.index(paths).roots
  }

  /** Stable across network completion order, file ordering and browser locales. */
  resolve(active: string | undefined, main: string, paths: readonly string[], automatic = true) {
    const exists = /\.(tex|ltx)$/i.test(main) && paths.includes(main)
    if (!automatic && exists) return main
    const { roots, parents, wrappers } = this.index(paths)
    const fallback = roots.includes(main) ? main : roots[0] ?? (exists && !this.entries.has(main) ? main : undefined)
    if (!active || !paths.includes(active)) return fallback

    // Invalid, missing and cyclic directives fall through to normal detection.
    const seen = new Set<string>()
    let path: string | undefined = active
    while (path && !seen.has(path)) {
      seen.add(path)
      const directive: string | undefined = this.entries.get(path)?.directive
      if (!directive) {
        if (path !== active && roots.includes(path)) return path
        break
      }
      path = resolveTexPath(path, directive)
    }
    // A body may compile on its own but bypass options set in the project
    // wrapper (for example anonymous submission). Keep unrelated roots independent.
    const standalone = roots.includes(active)
    if (standalone && !wrappers.has(main)) return active

    const visited = new Set([active])
    for (const child of visited) {
      for (const parent of parents.get(child) ?? []) visited.add(parent)
    }
    if (roots.includes(main) && visited.has(main)) return main
    if (standalone) return active
    return roots.find(root => visited.has(root)) ?? fallback
  }

  private index(paths: readonly string[]) {
    for (const path of this.pending.keys()) this.read(path)
    if (this.graph?.paths === paths) return this.graph
    const graph = texGraph(paths, this.entries)
    graph.roots.sort((a, b) => Number(b === 'main.tex') - Number(a === 'main.tex') ||
      graph.rank(a) - graph.rank(b) || a.split('/').length - b.split('/').length || (a < b ? -1 : a > b ? 1 : 0))
    this.graph = { paths, ...graph }
    return this.graph
  }
}
