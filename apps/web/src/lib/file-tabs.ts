export type FileTab = { path: string; docId?: string }
export type Tabs = { open: FileTab[]; recent: FileTab[] }
export const emptyTabs: Tabs = { open: [], recent: [] }

/** Only the active tab has a live Yjs provider. Never keep a second copy of its text. */
export function visit(tabs: Tabs, file: FileTab): Tabs {
  const open = tabs.open.some(t => t.path === file.path)
    ? tabs.open.map(t => t.path === file.path ? file : t)
    : [...tabs.open, file]
  return { open, recent: [file, ...tabs.recent.filter(t => t.path !== file.path)] }
}

export function activeTab(tabs: Tabs) {
  const paths = new Set(tabs.open.map(t => t.path))
  return tabs.recent.find(t => paths.has(t.path))
}

export function closeTab(tabs: Tabs, path: string): Tabs {
  return { ...tabs, open: tabs.open.filter(t => t.path !== path) }
}

export function reorder(tabs: Tabs, from: string, to: string): Tabs {
  const open = [...tabs.open]
  const i = open.findIndex(t => t.path === from)
  const j = open.findIndex(t => t.path === to)
  if (i < 0 || j < 0 || i === j) return tabs
  open.splice(j, 0, ...open.splice(i, 1))
  return { ...tabs, open }
}

export function reconcile(tabs: Tabs, files: { path: string; binary: boolean }[], docs: { path: string; id: string }[]): Tabs {
  const binary = new Set(files.filter(f => f.binary).map(f => f.path))
  const paths = new Map(docs.map(d => [d.id, d.path]))
  const update = (list: FileTab[]) => list.flatMap(tab => {
    const path = tab.docId ? paths.get(tab.docId) : binary.has(tab.path) ? tab.path : undefined
    return path ? [{ ...tab, path }] : []
  })
  return { open: update(tabs.open), recent: update(tabs.recent) }
}

export function moveBinaries(tabs: Tabs, from: string, to: string): Tabs {
  const move = (tab: FileTab) => !tab.docId && (tab.path === from || tab.path.startsWith(`${from}/`))
    ? { path: to + tab.path.slice(from.length) } : tab
  return { open: tabs.open.map(move), recent: tabs.recent.map(move) }
}
