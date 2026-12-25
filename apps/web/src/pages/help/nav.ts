import { t, tk } from '@/lib/i18n'

type Reader = { role?: string | null }
type Chapter = { id: string; title: string; admin?: boolean }

const groups: { label: string; sections: Chapter[] }[] = [
  {
    label: tk('Essentials'),
    sections: [
      { id: 'getting-started', title: tk('Getting started') },
      { id: 'projects', title: tk('Projects') },
      { id: 'templates', title: tk('Templates') },
    ],
  },
  {
    label: tk('Writing'),
    sections: [
      { id: 'editor', title: tk('Using the editor') },
      { id: 'files', title: tk('Files') },
      { id: 'references', title: tk('References') },
      { id: 'compiling', title: tk('Compiling and the PDF') },
    ],
  },
  {
    label: tk('Working together'),
    sections: [
      { id: 'collaboration', title: tk('Collaboration') },
      { id: 'history', title: tk('History') },
      { id: 'ai', title: tk('Agent') },
    ],
  },
  {
    label: tk('Configuration'),
    sections: [
      { id: 'settings', title: tk('Settings') },
      { id: 'admin', title: tk('Administration'), admin: true },
      { id: 'deployment', title: tk('Deployment and network'), admin: true },
    ],
  },
]

export const isHelpRoute = (route: string) => route === '/help' || route.startsWith('/help/')

export function helpGroups(user: Reader) {
  return groups.map(group => ({
    ...group,
    sections: group.sections.filter(s => !s.admin || user.role === 'admin' || user.role === 'manager'),
  }))
}

export const helpSections = (user: Reader) => helpGroups(user).flatMap(group => group.sections)

export function helpSection(route: string, user: Reader) {
  const id = route.slice('/help/'.length)
  const sections = helpSections(user)
  return sections.find(s => s.id === id) ?? sections[0]!
}

export const helpTitle = (route: string, user: Reader) => t(helpSection(route, user).title)
