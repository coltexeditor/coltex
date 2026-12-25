import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { SessionUser } from '@/lib/auth'
import { t, useLocale } from '@/lib/i18n'
import { DocView } from './doc-view'
import { loadDoc } from './documents'
import { helpSection, helpSections } from './nav'

/** The help documentation (`#/help/<section>`), opened from the user menu. */
export function HelpPage({ route, user }: { route: string; user: SessionUser }) {
  const locale = useLocale()
  const section = helpSection(route, user)
  const sections = useMemo(() => helpSections({ role: user.role }), [user.role])
  const index = sections.findIndex(s => s.id === section.id)
  const prev = sections[index - 1]
  const next = sections[index + 1]
  const [text, setText] = useState<string | null>()
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let cancelled = false
    setText(undefined)
    void loadDoc(locale, section.id).then(doc => { if (!cancelled) setText(doc) })
      .catch(() => { if (!cancelled) setText(null) })
    return () => {
      cancelled = true
    }
  }, [locale, section.id, retry])

  if (text === null) {
    return <div className="text-center"><Button variant="outline" onClick={() => setRetry(n => n + 1)}>{t('Try again')}</Button></div>
  }

  if (text === undefined) {
    return (
      <div className="mx-auto grid max-w-3xl gap-4 pt-2">
        <Skeleton className="h-9 w-56" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    )
  }

  return (
    <DocView
      markdown={text}
      chapter={section.id}
      sections={sections}
      footer={
        <nav className="mt-12 grid gap-3 border-t pt-6 sm:grid-cols-2 sm:gap-4">
          {prev && (
            <a href={`#/help/${prev.id}`} rel="prev" className="group min-w-0 rounded-lg border px-4 py-3.5 transition-colors hover:border-primary/50 hover:bg-primary/[0.035] focus-visible:outline-primary">
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <ChevronLeft className="size-3.5" /> {t('Previous section')}
              </span>
              <span className="mt-1 block font-medium text-primary">{t(prev.title)}</span>
            </a>
          )}
          {next && (
            <a href={`#/help/${next.id}`} rel="next" className="group min-w-0 rounded-lg border px-4 py-3.5 transition-colors hover:border-primary/50 hover:bg-primary/[0.035] focus-visible:outline-primary text-right sm:col-start-2">
              <span className="flex items-center justify-end gap-1 text-xs text-muted-foreground">
                {t('Next section')} <ChevronRight className="size-3.5" />
              </span>
              <span className="mt-1 block font-medium text-primary">{t(next.title)}</span>
            </a>
          )}
        </nav>
      }
    />
  )
}
