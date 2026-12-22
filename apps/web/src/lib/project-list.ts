import type { ProjectSummary, Tag } from '@coltex/shared'

export type ProjectOrder = { field: 'name' | 'ownerName' | 'updatedAt'; descending: boolean }

export function projectOrder(saved: string | null): ProjectOrder {
  const field = saved?.slice(1)
  if (saved && (saved[0] === '+' || saved[0] === '-') && (field === 'name' || field === 'ownerName' || field === 'updatedAt')) {
    return { field, descending: saved[0] === '-' }
  }
  return { field: 'updatedAt', descending: true }
}

export function filterProjects(projects: ProjectSummary[], tags: Tag[], query: string, order: ProjectOrder, locale: string) {
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' })
  const names = new Map(tags.map(tag => [tag.id, tag.name]))
  const terms = query.trim().toLocaleLowerCase(locale).split(/\s+/)
  const { field, descending } = order
  return projects.filter(p => {
    if (!terms[0]) return true
    const text = [p.name, p.ownerName, ...p.tagIds.map(id => names.get(id))].join(' ').toLocaleLowerCase(locale)
    return terms.every(term => text.includes(term))
  }).sort((a, b) => {
    const delta = field === 'updatedAt' ? Date.parse(a.updatedAt) - Date.parse(b.updatedAt) : collator.compare(a[field], b[field])
    return (descending ? -delta : delta) || collator.compare(a.name, b.name) || a.id.localeCompare(b.id)
  })
}

/** Resolve the anchor against the visible order, never against a stale index after sorting or filtering. */
export function selectRange(projects: { id: string }[], selected: Set<string>, id: string, anchor?: string) {
  const next = new Set(selected)
  const end = projects.findIndex(p => p.id === id)
  if (end < 0) return next
  const start = projects.findIndex(p => p.id === anchor)
  const first = start < 0 ? end : start
  for (const p of projects.slice(Math.min(first, end), Math.max(first, end) + 1)) {
    if (selected.has(id)) next.delete(p.id)
    else next.add(p.id)
  }
  return next
}
