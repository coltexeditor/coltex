/**
 * Just enough BibTeX parsing for the citation picker: each entry's key,
 * type and the fields people search by. Not a full parser (no @string
 * expansion or concatenation); entries it can't read are skipped.
 */

export type BibEntry = {
  key: string
  type: string
  path: string
  line: number
  offset: number
  doi: string
  title: string
  authors: string
  year: string
  venue: string
}

/** Field values, keyed by lower-case name, from an entry's body after its key. */
function fields(body: string): Map<string, string> {
  const out = new Map<string, string>()
  let i = 0
  while (i < body.length) {
    const name = /\s*,?\s*([A-Za-z][\w-]*)\s*=\s*/y
    name.lastIndex = i
    const m = name.exec(body)
    if (!m) break
    i = name.lastIndex
    let value = ''
    const open = body[i]
    if (open === '{' || open === '"') {
      const close = open === '{' ? '}' : '"'
      let depth = 0
      let j = i
      for (; j < body.length; j++) {
        const ch = body[j]
        if (ch === '\\') {
          j++
          continue
        }
        if (ch === '{') depth++
        else if (ch === '}' && --depth === 0 && open === '{') break
        else if (ch === close && depth === 0 && j > i) break
      }
      value = body.slice(i + 1, j)
      i = j + 1
    } else {
      const bare = /[^,}\s]*/y
      bare.lastIndex = i
      value = bare.exec(body)?.[0] ?? ''
      i = bare.lastIndex
    }
    out.set(m[1]!.toLowerCase(), value)
  }
  return out
}

/** Braces and common accent commands out of a field, for display and search. */
export function plainText(value: string): string {
  return value
    .replace(/\\[`'^"~=.uvHcdbtk]\s*\{?([A-Za-z])\}?/g, '$1')
    .replace(/\\(?:emph|textit|textbf|textsc|mathrm|text)\s*\{([^{}]*)\}/g, '$1')
    .replace(/[{}]/g, '')
    .replace(/\\&/g, '&')
    .replace(/~/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** A publisher or a book title can be displayed as a venue but cannot fill an article's journal field. */
export function missingJournal(entry: string): boolean {
  if (!/^\s*@article\b/i.test(entry)) return false
  const data = fields(entry.slice(entry.indexOf(',') + 1))
  return !plainText(data.get('journal') ?? '') && !plainText(data.get('journaltitle') ?? '')
}

/** "Smith, John and Li, Bo and Others" → "Smith, Li, Others". */
function surnames(authors: string): string {
  return plainText(authors)
    .split(/\s+and\s+/i)
    .map(a => (a.includes(',') ? a.split(',')[0]! : a.split(' ').at(-1)!).trim())
    .filter(Boolean)
    .join(', ')
}

export function parseBib(path: string, text: string): BibEntry[] {
  const entries: BibEntry[] = []
  const start = /@([A-Za-z]+)\s*([{(])/g
  const key = /\s*([^,\s{}()]+)\s*,/y
  let line = 1
  let cursor = 0
  for (let m = start.exec(text); m; m = start.exec(text)) {
    const type = m[1]!.toLowerCase()
    const skip = type === 'comment' || type === 'string' || type === 'preamble'
    key.lastIndex = start.lastIndex
    const id = skip ? undefined : key.exec(text)?.[1]
    if (!skip && !id) continue
    const close = m[2] === '(' ? ')' : '}'
    let depth = 0
    let quoted = false
    let j = start.lastIndex
    for (; j < text.length; j++) {
      if (text[j] === '\\') j++
      else if (text[j] === '{') depth++
      else if (text[j] === '}' && depth) depth--
      else if (!depth && text[j] === '"' && type !== 'comment') quoted = !quoted
      else if (!depth && !quoted && text[j] === close) break
    }
    start.lastIndex = j + 1
    if (!id) continue
    while (cursor < m.index) if (text[cursor++] === '\n') line++
    const f = fields(text.slice(key.lastIndex, j))
    entries.push({
      key: id,
      line,
      offset: m.index,
      doi: (f.get('doi') ?? '').trim().replace(/^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)/i, '').toLowerCase(),
      type,
      path,
      title: plainText(f.get('title') ?? ''),
      authors: surnames(f.get('author') ?? f.get('editor') ?? ''),
      year: (f.get('year') ?? f.get('date') ?? '').match(/\d{4}/)?.[0] ?? '',
      venue: plainText(f.get('journal') ?? f.get('journaltitle') ?? f.get('booktitle') ?? f.get('publisher') ?? ''),
    })
  }
  return entries
}

/** Keep all occurrences, including duplicates in one file. BibTeX keys are case-sensitive. */
export function duplicateEntries(entries: BibEntry[]) {
  const keys = new Map<string, number>()
  const dois = new Map<string, number>()
  for (const e of entries) {
    keys.set(e.key, (keys.get(e.key) ?? 0) + 1)
    if (e.doi) dois.set(e.doi, (dois.get(e.doi) ?? 0) + 1)
  }
  return {
    key: new Set(entries.filter(e => keys.get(e.key)! > 1)),
    doi: new Set(entries.filter(e => e.doi && dois.get(e.doi)! > 1)),
  }
}

/** Match all words, including a DOI or a source path. */
export function filterEntries(entries: BibEntry[], query: string): BibEntry[] {
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return entries
  return entries.filter(e => {
    const hay = `${e.key} ${e.title} ${e.authors} ${e.year} ${e.venue} ${e.doi} ${e.path}`.toLocaleLowerCase()
    return words.every(w => hay.includes(w))
  })
}
