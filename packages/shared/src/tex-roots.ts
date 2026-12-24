/** Resolve paths within the project, including relative magic comments in subfolders. */
export function resolveTexPath(from: string, name: string, exact = false): string | undefined {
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
  return exact || /\.(tex|ltx)$/i.test(path) ? path : path + '.tex'
}

export function parseTexSource(text: string) {
  const directive = text.match(/^[ \t]*%[ \t]*![ \t]*tex[ \t]+root[ \t]*=[ \t]*(.+)$/im)?.[1]?.trim()
  const source = text.replace(/(?<!\\)%.*$/gm, '').replace(/\\begin\{(verbatim\*?|lstlisting|minted|comment)\}[\s\S]*?\\end\{\1\}/g, '')
  // A wrapper can import its preamble instead of declaring the class here.
  const standalone = /\\document(?:class|style)\s*(?:\[[^\]]*\]\s*)?\{|\\begin\s*\{document\}/.test(source)
  const inputs = Array.from(source.matchAll(/\\(input|include|subfile|subfileinclude)\b\s*(?:\{([^{}]+)\}|([^\s{}]+))/g),
    m => ({ name: (m[2] ?? m[3])!.trim(), direct: m[1] === 'input' }))
  return { directive, standalone, inputs }
}

/** Only direct \input can supply the entire document. An \include or
 * \subfile of a standalone chapter does not make its parent an entry. */
export function texGraph(paths: readonly string[], entries: ReadonlyMap<string, ReturnType<typeof parseTexSource>>) {
  const files = new Set(paths)
  const parents = new Map<string, Set<string>>()
  const inputParents = new Map<string, Set<string>>()
  const roots = new Set<string>()
  const opaque = new Set<string>()
  const add = (map: Map<string, Set<string>>, child: string, parent: string) => {
    const list = map.get(child) ?? new Set<string>()
    list.add(parent)
    map.set(child, list)
  }
  for (const path of paths) {
    const entry = entries.get(path)
    if (!entry) continue
    if (entry.standalone) roots.add(path)
    for (const { name, direct } of entry.inputs) {
      const absolute = resolveTexPath('', name)
      const child = absolute && files.has(absolute) ? absolute : resolveTexPath(path, name)
      if (child && files.has(child)) {
        add(parents, child, path)
        if (direct) add(inputParents, child, path)
      } else if (direct && !entry.standalone && !/\.(tex|ltx)$/i.test(name)) {
        // Opaque inputs such as paper.inc are listed but never fetched for indexing.
        const root = resolveTexPath('', name, true)
        const local = resolveTexPath(path, name, true)
        if ((root && files.has(root)) || (local && files.has(local))) opaque.add(path)
      }
    }
  }
  // Walk backwards once, including nested wrappers. A cycle without a
  // document cannot seed the traversal. Do not promote ordinary chapters.
  const reachable = new Set(roots)
  for (const child of reachable) {
    for (const parent of inputParents.get(child) ?? []) reachable.add(parent)
  }
  const wrappers = new Set<string>()
  for (const path of paths) {
    if (roots.has(path) || parents.has(path)) continue
    if (reachable.has(path) || opaque.has(path)) {
      wrappers.add(path)
      roots.add(path)
    }
  }
  // Prefer a confirmed wrapper over its body. An opaque input alone should
  // not displace a known document when choosing a default for an import.
  const rank = (path: string) => !wrappers.has(path) ? 1 : reachable.has(path) ? 0 : 2
  return { parents, roots: [...roots], wrappers, rank }
}
