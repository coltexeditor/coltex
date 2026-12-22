import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { motion } from 'motion/react'
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  FileArchive,
  FilePlus2,
  FileText,
  FolderKanban,
  LayoutGrid,
  List,
  Pencil,
  Tag as TagIcon, // i18n-ignore
  Trash2,
  Undo2,
  Users,
  UsersRound,
  X,
} from 'lucide-react'
import type { ProjectSummary, Tag } from '@coltex/shared'
import { ProjectTags, ProjectActions, ProjectContextMenu, TagMenuItems, deleteOrLeave, setArchived, setTrashed } from '@/components/project-actions'
import { ProjectCard, ProjectCheckbox, ROLE_LABEL, type Selection } from '@/components/project-card'
import { FilterInput } from '@/components/shell/filter-input'
import { filterProjects, projectOrder, selectRange, type ProjectOrder } from '@/lib/project-list'
import { PageHeader } from '@/components/shell/app-shell'
import { COLUMN } from '@/lib/table'
import { cn } from '@/lib/utils'
import { openImportProject, openNewProject, openRenameProject } from '@/components/shell/project-dialogs'
import { deleteTag, openTagDialog } from '@/components/tag-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { UserAvatar } from '@/components/user-avatar'
import { timeAgo } from '@/lib/format'
import { intlLocale, plural, t, tk } from '@/lib/i18n'
import { navigate } from '@/lib/router'
import { useTags } from '@/lib/tags'
import { inView, useProjects, type ListView } from './projects-data'

type Filter = 'all' | 'owned' | 'shared'
type Layout = 'grid' | 'list'

const VIEW_KEY = 'coltex.projects.view'

const SORT_KEY = 'coltex.projects.sort'
const fields = { updatedAt: tk('Last edited'), name: tk('Project name'), ownerName: tk('Owner') }

function saved(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Storage can be disabled.
  }
}

function SortMenu({ order, change }: { order: ProjectOrder; change: (next: ProjectOrder) => void }) {
  const label = `${t('Sort by')}: ${t(fields[order.field])} · ${order.descending ? t('Descending') : t('Ascending')}`
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="bg-card px-2" title={label} aria-label={label}>
          {order.descending ? <ArrowDown /> : <ArrowUp />}
          <span className="hidden @3xl:block">{t(fields[order.field])}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={order.field} onValueChange={field => {
          if (field !== order.field) change({ field: field as ProjectOrder['field'], descending: field === 'updatedAt' })
        }}>
          {Object.entries(fields).map(([key, title]) => <DropdownMenuRadioItem key={key} value={key}>{t(title)}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value={order.descending ? 'desc' : 'asc'} onValueChange={v => change({ ...order, descending: v === 'desc' })}>
          <DropdownMenuRadioItem value="asc">{t('Ascending')}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="desc">{t('Descending')}</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function ProjectsPage({ view }: { view: ListView }) {
  const { projects, error, reload } = useProjects()
  const tags = useTags()
  const tag = view.kind === 'tag' ? tags?.find(x => x.id === view.tagId) : undefined
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [layout, setLayout] = useState<Layout>(() => saved(VIEW_KEY) === 'grid' ? 'grid' : 'list')
  const [order, setOrder] = useState(() => projectOrder(saved(SORT_KEY)))
  const anchor = useRef<string | undefined>(undefined)
  const results = useRef<HTMLDivElement>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const withFilter = view.kind === 'all' || view.kind === 'tag'

  const locale = intlLocale()
  const shown = useMemo(() => {
    const visible = (projects ?? []).filter(p => inView(p, view) && (
      !withFilter || filter === 'all' || (filter === 'owned' ? p.role === 'owner' : p.role !== 'owner')
    ))
    return filterProjects(visible, tags ?? [], query, order, locale)
  }, [projects, tags, query, filter, view, withFilter, order, locale])

  // Keep only selected projects that are still on screen (after a reload, a search, or a move).
  useEffect(() => {
    setSelected(current => {
      const visible = new Set(shown.map(p => p.id))
      const next = new Set([...current].filter(id => visible.has(id)))
      return next.size === current.size ? current : next
    })
  }, [shown])

  const changeOrder = (next: ProjectOrder) => {
    setOrder(next)
    remember(SORT_KEY, (next.descending ? '-' : '+') + next.field)
  }
  const toggle = (id: string, range: boolean) => {
    const start = range && selected.size ? anchor.current : undefined
    setSelected(prev => selectRange(shown, prev, id, start))
    if (!start || !shown.some(p => p.id === start)) anchor.current = id
  }
  const selectAll = (on: boolean) => {
    anchor.current = undefined
    setSelected(new Set(on ? shown.map(p => p.id) : []))
  }
  const picked = shown.filter(p => selected.has(p.id))
  const selection = { selected, toggle }
  const all = picked.length === 0 ? false : picked.length === shown.length ? true : 'indeterminate'
  const checkAll = <Checkbox checked={all} onCheckedChange={v => selectAll(v === true)} aria-label={t('Select all')} />
  const links = () => Array.from(results.current?.querySelectorAll<HTMLAnchorElement>('a[data-project]') ?? [])
  const navigateResults = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
    if (!(e.target instanceof HTMLElement) || !e.currentTarget.contains(e.target)) return
    if (e.key === 'Escape' && picked.length && !e.target.closest('input,textarea,[aria-expanded=true]')) {
      selectAll(false)
      return
    }
    if (!e.target.matches('a[data-project]')) return
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End', ' ', 'F2'].includes(e.key)) return
    const items = links()
    const index = items.findIndex(a => a === e.target)
    const p = shown.find(project => project.id === items[index]?.dataset.project)
    if (!p) return
    // Use the actual grid, including a collapsed sidebar or a partly filled last row.
    const grid = e.target.closest('[data-grid]')
    const columns = grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 1
    const step = { ArrowDown: columns, ArrowUp: -columns, ArrowLeft: -1, ArrowRight: 1, Home: -index, End: items.length - index - 1 }
    if (Object.hasOwn(step, e.key)) items[index + step[e.key as keyof typeof step]]?.focus()
    else if (e.key === ' ') toggle(p.id, e.shiftKey)
    else if (e.key === 'F2' && (p.role === 'owner' || p.role === 'editor')) openRenameProject(p.id, p.name)
    else return
    e.preventDefault()
  }
  const { title, empty } = viewText(view, tag)

  return (
    <div className="@container" ref={results} onKeyDown={navigateResults}>
      <PageHeader
        title={
          tag ? (
            <span className="flex items-center gap-2">
              <span className="size-3 rounded-full" style={{ background: tag.color }} />
              {tag.name}
            </span>
          ) : (
            title
          )
        }
        actions={
          tag ? (
            <>
              <Button variant="outline" onClick={() => openTagDialog({ tag })}>
                <Pencil /> {t('Edit tag')}
              </Button>
              <Button variant="outline" onClick={() => void deleteTag(tag)}>
                <Trash2 /> {t('Delete tag')}
              </Button>
            </>
          ) : view.kind === 'all' ? (
            <>
              <Button variant="outline" onClick={openImportProject}>
                <FileArchive /> {t('Import')}
              </Button>
              <Button onClick={openNewProject}>
                <FilePlus2 /> {t('New project')}
              </Button>
            </>
          ) : undefined
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="w-full @xl:w-auto @xl:min-w-48 @xl:max-w-80 @xl:flex-1">
          <FilterInput label={t('Search by name, owner or tag')} value={query} onChange={setQuery} onFirst={() => links()[0]?.focus()} />
        </div>
        {withFilter && (
          <Tabs className="min-w-0 max-w-full" value={filter} onValueChange={v => setFilter(v as Filter)}>
            <TabsList className="max-w-full @max-xs:[&>button]:text-xs">
              <TabsTrigger value="all">{t('All')}</TabsTrigger>
              <TabsTrigger value="owned">{t('Owned by me')}</TabsTrigger>
              <TabsTrigger value="shared">{t('Shared')}</TabsTrigger>
            </TabsList>
          </Tabs>
        )}
        <div className="ml-auto flex items-center gap-2">
          <SortMenu order={order} change={changeOrder} />
          <ToggleGroup
            type="single"
            variant="outline"
            value={layout}
            onValueChange={v => {
              if (!v) return
              setLayout(v as Layout)
              remember(VIEW_KEY, v)
            }}
            className="bg-card"
          >
            <ToggleGroupItem value="list" aria-label={t('List view')}>
              <List />
            </ToggleGroupItem>
            <ToggleGroupItem value="grid" aria-label={t('Grid view')}>
              <LayoutGrid />
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
      </div>
      {(picked.length > 0 || (layout === 'grid' && shown.length > 0)) && (
        <div className="mb-3 flex min-h-8 flex-wrap items-center gap-2 text-sm">
          {layout === 'grid' && <label className="flex items-center gap-2">{checkAll} {t('Select all')}</label>}
          {picked.length > 0 && (
            <>
              <span role="status" className="font-medium">{plural(picked.length, '{n} selected', '{n} selected')}</span>
              <BulkActions view={view} projects={picked} />
              <Button variant="ghost" size="sm" onClick={() => selectAll(false)}>
                <X /> {t('Clear selection')}
              </Button>
            </>
          )}
        </div>
      )}
      {error && (
        <div role="alert" className="mb-4 flex items-center gap-3 text-sm text-destructive">
          {error}
          <Button variant="outline" onClick={reload}>{t('Try again')}</Button>
        </div>
      )}
      {!projects && error ? null : !projects ? (
        <div className="grid gap-2">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-14 rounded-lg" />
          ))}
        </div>
      ) : shown.length === 0 ? (
        <Card>
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">{empty.icon}</EmptyMedia>
              <EmptyTitle>{query || filter !== 'all' ? t('No matching projects') : empty.title}</EmptyTitle>
            </EmptyHeader>
            {!query && filter === 'all' && view.kind === 'all' && (
              <EmptyContent className="flex-row justify-center">
                <Button onClick={openNewProject}>
                  <FilePlus2 /> {t('New project')}
                </Button>
              </EmptyContent>
            )}
          </Empty>
        </Card>
      ) : layout === 'grid' ? (
        <div data-grid className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-4">
          {shown.map((p, i) => <ProjectCard key={p.id} project={p} index={i} selection={selection} />)}
        </div>
      ) : (
        <ProjectTable projects={shown} selection={selection} checkAll={checkAll} order={order} changeOrder={changeOrder} />
      )}
    </div>
  )
}

function viewText(view: ListView, tag: Tag | undefined): { title: string; empty: { icon: ReactNode; title: string } } {
  switch (view.kind) {
    case 'shared':
      return { title: t('Shared with me'), empty: { icon: <UsersRound />, title: t('Nothing shared with you yet') } }
    case 'archived':
      return { title: t('Archived'), empty: { icon: <Archive />, title: t('Nothing archived') } }
    case 'trash':
      return { title: t('Trash'), empty: { icon: <Trash2 />, title: t('The trash is empty') } }
    case 'tag':
      return { title: tag?.name ?? t('Tag'), empty: { icon: <TagIcon />, title: t('No projects with this tag') } }
    default:
      return { title: t('Workspace'), empty: { icon: <FolderKanban />, title: t('No projects yet') } }
  }
}

/** Actions for the selected projects; what's offered depends on where they are. */
function BulkActions({ view, projects }: { view: ListView; projects: ProjectSummary[] }) {
  const tagsMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm">
          <TagIcon /> {t('Tags')}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 w-52 overflow-y-auto">
        <TagMenuItems projects={projects} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
  if (view.kind === 'trash') {
    const owned = projects.some(p => p.role === 'owner')
    return (
      <>
        <Button variant="outline" size="sm" onClick={() => void setTrashed(projects, false)}>
          <Undo2 /> {t('Restore')}
        </Button>
        <Button variant="destructive" size="sm" onClick={() => void deleteOrLeave(projects)}>
          <Trash2 /> {owned ? t('Delete forever') : t('Leave')}
        </Button>
      </>
    )
  }
  const archived = view.kind === 'archived'
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => void setArchived(projects, !archived)}>
        {archived ? <ArchiveRestore /> : <Archive />} {archived ? t('Unarchive') : t('Archive')}
      </Button>
      <Button variant="outline" size="sm" onClick={() => void setTrashed(projects, true)}>
        <Trash2 /> {t('Move to trash')}
      </Button>
      {tagsMenu}
    </>
  )
}

function ProjectTable({
  projects,
  selection,
  checkAll,
  order,
  changeOrder,
}: {
  projects: ProjectSummary[]
  selection: Selection
  checkAll: ReactNode
  order: ProjectOrder
  changeOrder: (next: ProjectOrder) => void
}) {
  const heading = (field: ProjectOrder['field'], className: string) => {
    const active = order.field === field
    const Icon = !active ? ArrowUpDown : order.descending ? ArrowDown : ArrowUp
    return (
      <TableHead className={className} aria-sort={!active ? undefined : order.descending ? 'descending' : 'ascending'}>
        <button
          className="group/sort flex max-w-full items-center gap-1 rounded-sm text-left whitespace-normal hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => changeOrder({ field, descending: active ? !order.descending : field === 'updatedAt' })}
        >
          {t(fields[field])}
          <Icon className={cn('size-3.5 shrink-0', !active && 'opacity-0 group-hover/sort:opacity-60 group-focus-visible/sort:opacity-60')} />
        </button>
      </TableHead>
    )
  }
  // Columns follow the card's width (container queries), not the window's: the sidebar takes a varying share.
  return (
    <Card className="@container gap-0 overflow-hidden py-0">
      <Table className="table-fixed">
        <TableHeader>
          <TableRow className="bg-muted/40 hover:bg-muted/40">
            <TableHead className="w-10 pl-4">{checkAll}</TableHead>
            {heading('name', 'w-auto')}
            {heading('ownerName', cn(COLUMN.gap, 'w-44 @max-2xl:hidden'))}
            <TableHead className={cn(COLUMN.gap, 'w-44 @max-5xl:hidden')}>{t('Access')}</TableHead>
            <TableHead className={cn(COLUMN.gap, 'w-56 @max-4xl:hidden')}>{t('Tags')}</TableHead>
            {heading('updatedAt', cn(COLUMN.gap, 'w-48 @max-xl:hidden'))}
            <TableHead className="w-12" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {projects.map((p, i) => (
              <ProjectContextMenu key={p.id} project={p}>
                <motion.tr
                  layout="position"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(i, 6) * 0.02, duration: 0.16 }}
                  onClick={e => {
                    if (e.ctrlKey || e.metaKey || e.shiftKey) window.open(`#/project/${p.id}`, '_blank', 'noopener')
                    else navigate(`/project/${p.id}`)
                  }}
                  data-selected={selection.selected.has(p.id)}
                  className="group cursor-pointer border-b transition-colors hover:bg-accent/40 has-[:focus-visible]:bg-accent/60 data-[selected=true]:bg-accent/60"
                >
                  <TableCell className="pl-4" onClick={e => e.stopPropagation()}>
                    <ProjectCheckbox project={p} selection={selection} />
                  </TableCell>
                  {/* Takes the free width, so a long name truncates instead of pushing the actions out of view. */}
                  <TableCell>
                    <div className="flex items-center gap-3">
                      <FileText className="size-4 shrink-0 text-muted-foreground @max-sm:hidden" />
                      <div className="min-w-0 flex-1">
                        <a
                          href={`#/project/${p.id}`} data-project={p.id} title={p.name}
                          className="block truncate rounded-sm font-medium hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                          onClick={e => e.stopPropagation()}
                        >{p.name}</a>
                        <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                          <span className="truncate">
                            {p.rootFile}
                            {p.role !== 'owner' && <span className="@2xl:hidden"> · {p.ownerName}</span>}
                            <span className="@xl:hidden"> · {timeAgo(p.updatedAt)}</span>
                          </span>
                          <ProjectTags project={p} className="min-h-5 @4xl:hidden" />
                        </div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className={cn(COLUMN.gap, '@max-2xl:hidden')}>
                    <div className="flex items-center gap-2">
                      <UserAvatar id={p.ownerId} name={p.ownerName} className="size-6 text-[11px]" />
                      <span className="truncate text-sm">{p.role === 'owner' ? t('You') : p.ownerName}</span>
                    </div>
                  </TableCell>
                  <TableCell className={cn(COLUMN.gap, '@max-5xl:hidden')}>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary">{t(ROLE_LABEL[p.role])}</Badge>
                      {p.memberCount > 1 && (
                        <span className="flex items-center gap-1 text-xs text-muted-foreground">
                          <Users className="size-3.5" /> {p.memberCount}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className={cn(COLUMN.gap, '@max-4xl:hidden')} onClick={e => e.stopPropagation()}>
                    <ProjectTags project={p} />
                  </TableCell>
                  <TableCell className={cn(COLUMN.gap, 'text-sm whitespace-normal text-muted-foreground @max-xl:hidden')} title={new Date(p.updatedAt).toLocaleString(intlLocale())}>
                    {timeAgo(p.updatedAt)}
                  </TableCell>
                  <TableCell onClick={e => e.stopPropagation()}>
                    <ProjectActions project={p} />
                  </TableCell>
                </motion.tr>
              </ProjectContextMenu>
          ))}
        </TableBody>
      </Table>
    </Card>
  )
}
