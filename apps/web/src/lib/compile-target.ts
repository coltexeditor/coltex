import { textSourceString, type TextSource } from './text-source.ts'

/** Resolve paths within the project, including relative magic comments in subfolders. */
function resolve(from: string, name: string): string | undefined {
  const parts = from.split('/').slice(0, -1)
  const relative = name.trim().replace(/^"(.*)"$/, '$1').replaceAll('\\', '/')
  if (!relative || /^(?:\/|[a-z]:\/)/i.test(relative)) return
  for (const part of relative.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (!parts.pop()) return
    } else parts.push(part)
  }
  const path = parts.join('/')
  return /\.(tex|ltx)$/i.test(path) ? path : path + '.tex'
}

function parse(text: string) {
  const directive = text.match(/^[ \t]*%[ \t]*![ \t]*tex[ \t]+root[ \t]*=[ \t]*(.+)$/im)?.[1]?.trim()
  const source = text.replace(/(?<!\\)%.*$/gm, '').replace(/\\begin\{(verbatim\*?|lstlisting|minted|comment)\}[\s\S]*?\\end\{\1\}/g, '')
  // A wrapper can import its preamble instead of declaring the class here.
  const standalone = /\\document(?:class|style)\s*(?:\[[^\]]*\]\s*)?\{|\\begin\s*\{document\}/.test(source)
  const inputs = Array.from(source.matchAll(/\\(?:input|include|subfile|subfileinclude)\b\s*(?:\{([^{}]+)\}|([^\s{}]+))/g), m => (m[1] ?? m[2])!.trim())
  return { directive, standalone, inputs }
}

/** Reuse the editor's source cache. Opening a chapter never fetches the tree again. */
export class CompileTargets {
  private readonly entries = new Map<string, ReturnType<typeof parse>>()

  private readonly pending = new Map<string, TextSource>()
  // An immediate compile or tab switch can parse an edit before the UI timer runs.
  private unpublished = false
  private graph?: { paths: readonly string[]; parents: Map<string, Set<string>>; roots: string[] }

  private read(path: string) {
    const source = this.pending.get(path)
    const previous = this.entries.get(path)
    if (source === undefined) return
    this.pending.delete(path)
    const next = parse(textSourceString(source))
    const changed = !previous || next.directive !== previous.directive || next.standalone !== previous.standalone ||
      next.inputs.length !== previous.inputs.length || next.inputs.some((input, i) => input !== previous.inputs[i])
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
    const { roots, parents } = this.index(paths)
    if (!automatic && roots.includes(main)) return main
    const fallback = roots.includes(main) ? main : roots[0] ?? (paths.includes(main) && !this.entries.has(main) ? main : undefined)
    if (!active || !paths.includes(active)) return fallback

    // Invalid, missing and cyclic directives fall through to normal detection.
    const seen = new Set<string>()
    let path: string | undefined = active
    while (path && !seen.has(path)) {
      seen.add(path)
      const directive: string | undefined = this.entries.get(path)?.directive
      if (!directive) {
        if (roots.includes(path)) return path
        break
      }
      path = resolve(path, directive)
    }
    if (roots.includes(active)) return active

    const visited = new Set([active])
    for (const child of visited) {
      for (const parent of parents.get(child) ?? []) visited.add(parent)
    }
    if (roots.includes(main) && visited.has(main)) return main
    return roots.find(root => visited.has(root)) ?? fallback
  }

  private index(paths: readonly string[]) {
    for (const path of this.pending.keys()) this.read(path)
    if (this.graph?.paths === paths) return this.graph
    const files = new Set(paths)
    const parents = new Map<string, Set<string>>()
    const roots: string[] = []
    for (const path of paths) {
      const entry = this.entries.get(path)
      if (!entry) continue
      if (entry.standalone) roots.push(path)
      for (const input of entry.inputs) {
        const absolute = resolve('', input)
        const child = absolute && files.has(absolute) ? absolute : resolve(path, input)
        if (!child || !files.has(child)) continue
        const list = parents.get(child) ?? new Set<string>()
        list.add(path)
        parents.set(child, list)
      }
    }
    roots.sort((a, b) => Number(b === 'main.tex') - Number(a === 'main.tex') ||
      a.split('/').length - b.split('/').length || (a < b ? -1 : a > b ? 1 : 0))
    this.graph = { paths, parents, roots }
    return this.graph
  }
}
