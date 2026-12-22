import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ProjectSummary } from '@coltex/shared'
import { PROJECTS_CHANGED } from '@/components/shell/project-dialogs'
import { api } from '@/lib/api'

/** The user's projects, reloaded when one is created, imported or deleted. */
export function useProjectList(route: string | null) {
  const [projects, setProjects] = useState<ProjectSummary[]>()
  const [error, setError] = useState<string>()

  // Responses to rapid bulk edits can arrive in reverse order.
  const generation = useRef(0)
  const reload = useCallback(() => {
    const request = ++generation.current
    api.listProjects().then(
      p => {
        if (generation.current !== request) return
        setProjects(p)
        setError(undefined)
      },
      e => { if (generation.current === request) setError((e as Error).message) },
    )
  }, [])

  useEffect(() => {
    if (route === null) return
    reload()
    window.addEventListener(PROJECTS_CHANGED, reload)
    return () => {
      ++generation.current
      window.removeEventListener(PROJECTS_CHANGED, reload)
    }
  }, [reload, route])

  return { projects, error, reload }
}

/** The sidebar counts and the table must reflect the same response. */
export const ProjectList = createContext<ReturnType<typeof useProjectList> | null>(null)

export function useProjects() {
  const list = useContext(ProjectList)
  if (!list) throw new Error('Missing project list provider')
  return list
}

/** Which part of the user's list a page shows (Overleaf's sidebar filters). */
export type ListView = { kind: 'all' } | { kind: 'shared' } | { kind: 'archived' } | { kind: 'trash' } | { kind: 'tag'; tagId: string }

/** Whether a project belongs in a view (before search and the owner filter). As in Overleaf, archived and trashed projects only show in their own views. */
export function inView(p: ProjectSummary, view: ListView): boolean {
  switch (view.kind) {
    case 'archived':
      return p.archived
    case 'trash':
      return p.trashed
    case 'shared':
      return !p.archived && !p.trashed && p.role !== 'owner'
    case 'tag':
      return !p.archived && !p.trashed && p.tagIds.includes(view.tagId)
    default:
      return !p.archived && !p.trashed
  }
}
