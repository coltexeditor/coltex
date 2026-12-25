// Stable links across translations. Each list follows the ## headings in the
// corresponding chapter. The documentation test checks all locales.
export const sectionAnchors: Record<string, string[]> = {
  'getting-started': ['create', 'write', 'compile', 'share', 'next'],
  projects: ['list', 'rename', 'tags', 'archive', 'copies', 'import'],
  templates: ['create', 'publish', 'import', 'convert', 'catalogue'],
  editor: ['layout', 'modes', 'toolbar', 'autocomplete', 'errors', 'spelling', 'menu', 'outline', 'search', 'settings', 'shortcuts'],
  files: ['tree', 'linked', 'git'],
  references: ['cite', 'add', 'zotero'],
  compiling: ['compiler', 'options', 'logs', 'sync', 'layout', 'window', 'downloads', 'word'],
  collaboration: ['invite', 'editing', 'recovery', 'comments', 'tracking', 'chat', 'notifications'],
  history: ['save', 'compare', 'restore'],
  ai: ['overview', 'permissions', 'web', 'models', 'chats', 'skills', 'mcp'],
  settings: ['groups', 'verification', 'activity'],
  admin: ['users', 'sign-ins', 'ai', 'backups', 'monitoring', 'network'],
  deployment: ['install', 'sign-in', 'addresses', 'tailscale', 'cloudflare', 'settings', 'examples', 'security'],
}

export const helpHref = (id: string, anchor?: string) => `#/help/${id}${anchor ? '?section=' + anchor : ''}`

const plain = (s: string) => s.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[`*]/g, '').replace(/^[-#>]+ |\|/gm, ' ').replace(/\s+/g, ' ').trim()

export function outline(id: string, markdown: string) {
  const sections = [...markdown.matchAll(/^## (.+)$/gm)]
  return sections.map((heading, i) => ({
    anchor: sectionAnchors[id]?.[i] ?? String(i + 1),
    title: plain(heading[1]!),
    offset: heading.index!,
    end: sections[i + 1]?.index ?? markdown.length,
  }))
}

export type Entry = { href: string; chapter: string; heading: string; body: string }

export function indexChapter(id: string, chapter: string, markdown: string): Entry[] {
  const headings = outline(id, markdown)
  return [
    { href: helpHref(id), chapter, heading: '', body: plain(markdown.slice(0, headings[0]?.offset)) },
    ...headings.map(h => ({
      href: helpHref(id, h.anchor), chapter, heading: h.title,
      body: plain(markdown.slice(markdown.indexOf('\n', h.offset), h.end)),
    })),
  ]
}

export function searchHelp(index: Entry[], query: string) {
  if (!query.trim()) return []
  const terms = query.trim().toLowerCase().split(/\s+/)
  return index.flatMap(entry => {
    const title = (entry.heading || entry.chapter).toLowerCase()
    const body = entry.body.toLowerCase()
    const chapter = entry.chapter.toLowerCase()
    let score = 0
    let first = -1
    for (const term of terms) {
      const pos = body.indexOf(term)
      if (title.includes(term)) score += title === term ? 8 : 4
      else if (pos >= 0) score++
      else if (!chapter.includes(term)) return []
      if (pos >= 0 && (first < 0 || pos < first)) first = pos
    }
    if (!score) return []
    // Keep the first body match visible even on a narrow phone.
    const start = Math.max(0, first - 18)
    const snippet = (start ? '…' : '') + entry.body.slice(start, start + 150)
    return [{ ...entry, score, snippet }]
  }).sort((a, b) => b.score - a.score)
}
