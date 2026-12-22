// ColTex: build project-wide completion metadata from the project's source
// files on the client (Overleaf computes this on its servers).

import type { Folder } from '../types/folder'
import type { Metadata, PackageCommand } from '../extensions/language'

/** Drop `%` comments (but not `\%`) so commented-out labels and packages are ignored. */
function stripComments(tex: string): string {
  return tex.replace(/(^|[^\\])%.*$/gm, '$1')
}

const LABEL = /\\label\s*\{([^{}]+)\}/g
/** `label=` key in optional arguments, e.g. listings or cleveref-style options. */
const LABEL_OPTION = /\blabel\s*=\s*\{?([^,{}\]\s]+)\}?/g
const USEPACKAGE = /\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{([^}]+)\}/g
const BIB_ENTRY = /@([a-zA-Z]+)\s*[{(]\s*([^,\s{}()]+)\s*,/g
const NON_ENTRIES = new Set(['string', 'comment', 'preamble'])

export function extractTexMetadata(tex: string): { labels: string[]; packages: string[] } {
  const src = stripComments(tex)
  const labels = [...src.matchAll(LABEL), ...src.matchAll(LABEL_OPTION)].map(m => m[1]!.trim())
  const packages = [...src.matchAll(USEPACKAGE)].flatMap(m =>
    m[1]!
      .split(',')
      .map(p => p.trim())
      .filter(Boolean),
  )
  return { labels, packages }
}

export function extractBibKeys(bib: string): string[] {
  return [...bib.matchAll(BIB_ENTRY)].filter(m => !NON_ENTRIES.has(m[1]!.toLowerCase())).map(m => m[2]!)
}

/** Shape a flat list of project paths into Overleaf's folder structure (docs = text files). */
export function buildFolder(files: { path: string; binary: boolean }[]): Folder {
  const root: Folder = { name: '', docs: [], fileRefs: [], folders: [] }
  for (const file of files) {
    const parts = file.path.split('/')
    let folder = root
    for (const name of parts.slice(0, -1)) {
      let next = folder.folders.find(f => f.name === name)
      if (!next) {
        next = { name, docs: [], fileRefs: [], folders: [] }
        folder.folders.push(next)
      }
      folder = next
    }
    ;(file.binary ? folder.fileRefs : folder.docs).push({ name: parts.at(-1)! })
  }
  return root
}

type SourceMetadata = { labels: string[]; packages: string[]; keys: string[] }
type ProjectFiles = { path: string; binary: boolean }[]

/** One cache per editor. Reuse parsing, never the mutable completion sets. */
export class MetadataCache {
  private sources = new Map<string, { text: string; data: SourceMetadata }>()
  private tree?: { files: ProjectFiles; folder: Folder }

  folder(files: ProjectFiles) {
    if (this.tree?.files !== files) this.tree = { files, folder: buildFolder(files) }
    return this.tree.folder
  }

  prune(contents: Map<string, string>) {
    for (const path of this.sources.keys()) if (!contents.has(path)) this.sources.delete(path)
  }

  read(path: string, text: string) {
    const previous = this.sources.get(path)
    if (previous?.text === text) return previous.data
    const data = /\.bib$/i.test(path)
      ? { labels: [], packages: [], keys: extractBibKeys(text) }
      : { ...extractTexMetadata(text), keys: [] }
    this.sources.set(path, { text, data })
    return data
  }
}

export function buildProjectMetadata(
  files: { path: string; binary: boolean }[],
  contents: Map<string, string>,
  /** Overleaf's package → commands mapping (`loadPackageCommands`), once loaded. */
  packageCommands?: Record<string, PackageCommand[]>,
  cache = new MetadataCache(),
): Metadata {
  const labels = new Set<string>()
  const packageNames = new Set<string>()
  const referenceKeys = new Set<string>()
  cache.prune(contents)
  for (const [path, text] of contents) {
    if (!/\.(tex|sty|cls|ltx|bib)$/i.test(path)) continue
    const meta = cache.read(path, text)
    for (const key of meta.keys) referenceKeys.add(key)
    for (const label of meta.labels) labels.add(label)
    for (const name of meta.packages) packageNames.add(name)
  }
  // As in Overleaf: the commands of every package the project loads.
  const commands = packageCommands ? [...packageNames].flatMap(name => packageCommands[name] ?? []) : []
  return { labels, packageNames, referenceKeys, commands, fileTreeData: cache.folder(files) }
}
