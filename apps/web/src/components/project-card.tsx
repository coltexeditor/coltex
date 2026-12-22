import { motion } from 'motion/react'
import { FileText, Users } from 'lucide-react'
import type { ProjectSummary } from '@coltex/shared'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { UserAvatar } from '@/components/user-avatar'
import { timeAgo } from '@/lib/format'
import { intlLocale, plural, t, tk } from '@/lib/i18n'
import { ProjectActions, ProjectContextMenu, ProjectTags } from './project-actions'

export const ENGINE_LABEL = { pdflatex: 'pdfLaTeX', xelatex: 'XeLaTeX', lualatex: 'LuaLaTeX' } as const
export const ROLE_LABEL = { owner: tk('Owner'), editor: tk('Can edit'), reviewer: tk('Can review'), viewer: tk('Can view') } as const

export type Selection = { selected: Set<string>; toggle: (id: string, range: boolean) => void }

export function ProjectCheckbox({ project, selection }: { project: ProjectSummary; selection: Selection }) {
  return (
    <Checkbox
      checked={selection.selected.has(project.id)}
      onClick={e => selection.toggle(project.id, e.shiftKey)}
      aria-label={t('Select {name}', { name: project.name })}
    />
  )
}

export function ProjectCard({ project, index, selection }: { project: ProjectSummary; index: number; selection: Selection }) {
  const selected = selection.selected.has(project.id)
  return (
    <ProjectContextMenu project={project}>
      <motion.div
        layout="position"
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: Math.min(index, 6) * 0.02, duration: 0.16 }}
      >
        <Card
          data-selected={selected}
          className="group relative h-full gap-3 p-4 transition-colors hover:ring-primary/40 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring data-[selected=true]:bg-accent/50 data-[selected=true]:ring-primary"
        >
          <a
            data-project={project.id}
            href={`#/project/${project.id}`}
            className="absolute inset-0 rounded-[inherit] outline-none"
            title={project.name}
            aria-label={t('Open {name}', { name: project.name })}
          />
          <div className="pointer-events-none relative flex items-center gap-2">
            <div className="pointer-events-auto flex"><ProjectCheckbox project={project} selection={selection} /></div>
            <span className="truncate text-xs text-muted-foreground">{t(ROLE_LABEL[project.role])}</span>
            {project.engine !== 'auto' && <Badge variant="secondary">{ENGINE_LABEL[project.engine]}</Badge>}
            <div className="pointer-events-auto -mr-1 ml-auto"><ProjectActions project={project} /></div>
          </div>
          <div className="pointer-events-none">
            <div className="line-clamp-2 font-medium wrap-anywhere">{project.name}</div>
            <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
              <FileText className="size-3.5 shrink-0" /> <span className="truncate">{project.rootFile}</span>
            </div>
          </div>
          <ProjectTags project={project} className="relative -ml-1 w-fit" />
          <div className="pointer-events-none mt-auto flex items-center gap-2 border-t pt-3 text-xs text-muted-foreground">
            <UserAvatar id={project.ownerId} name={project.ownerName} className="size-5 text-[11px]" />
            <span className="truncate">{project.role === 'owner' ? t('You') : project.ownerName}</span>
            {project.memberCount > 1 && (
              <span className="flex items-center gap-1" title={plural(project.memberCount, '{n} person has access', '{n} people have access')}>
                <Users className="size-3.5" /> {project.memberCount}
              </span>
            )}
            <time className="ml-auto truncate" dateTime={project.updatedAt} title={new Date(project.updatedAt).toLocaleString(intlLocale())}>
              {timeAgo(project.updatedAt)}
            </time>
          </div>
        </Card>
      </motion.div>
    </ProjectContextMenu>
  )
}
