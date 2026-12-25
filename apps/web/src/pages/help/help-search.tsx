import { useEffect, useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { Command, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import type { SessionUser } from '@/lib/auth'
import { t, useLocale } from '@/lib/i18n'
import { formatKeys } from '@/lib/platform'
import { loadDoc } from './documents'
import { helpSections } from './nav'
import { helpHref, indexChapter, searchHelp, type Entry } from './outline'

function Snippet({ text, query }: { text: string; query: string }) {
  const body = text.toLowerCase()
  const first = query.trim().toLowerCase().split(/\s+/)
    .map(term => ({ start: body.indexOf(term), length: term.length }))
    .filter(match => match.start >= 0)
    .sort((a, b) => a.start - b.start)[0]
  if (!first) return text
  const end = first.start + first.length
  return <>{text.slice(0, first.start)}<mark className="bg-transparent font-semibold text-primary">{text.slice(first.start, end)}</mark>{text.slice(end)}</>
}

function Results({ user, close }: { user: SessionUser; close: () => void }) {
  const locale = useLocale()
  const sections = useMemo(() => helpSections(user), [user])
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState<Entry[]>()
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let cancelled = false
    setFailed(false)
    setIndex(undefined)
    void Promise.all(sections.map(async s => indexChapter(s.id, t(s.title), await loadDoc(locale, s.id))))
      .then(parts => { if (!cancelled) setIndex(parts.flat()) })
      .catch(() => { if (!cancelled) setFailed(true) })
    return () => { cancelled = true }
  }, [sections, locale, retry])

  const results = query.trim()
    ? searchHelp(index ?? [], query)
    : sections.map(s => ({ href: helpHref(s.id), chapter: t(s.title), heading: '', snippet: '' }))

  return (
    <Command shouldFilter={false} label={t('Search help')} className="gap-2 p-2">
      <div className="pr-8">
        <CommandInput autoFocus maxLength={120} placeholder={t('Search help')} value={query} onValueChange={setQuery} />
      </div>
      <CommandList className="max-h-[min(52dvh,26rem)] border-t pt-1" key={query}>
        {!results.length && (
          <div role="status" className="p-6 text-center text-sm text-muted-foreground">
            {failed ? <Button variant="outline" onClick={() => setRetry(n => n + 1)}>{t('Try again')}</Button>
              : index ? t('No results') : t('Loading…')}
          </div>
        )}
        {results.map(result => (
          <CommandItem key={result.href} value={result.href}
            className="cursor-pointer flex-col items-start gap-1 px-3 py-2 [overflow-wrap:anywhere] data-selected:bg-primary/10 [&>svg]:hidden"
            onSelect={() => {
              close()
              if (location.hash === result.href) window.dispatchEvent(new Event('help-locate'))
              else location.hash = result.href
            }}>
            <span className="font-medium">
              {result.heading && <span className="text-muted-foreground">{result.chapter} › </span>}
              {result.heading || result.chapter}
            </span>
            {result.snippet && <span className="line-clamp-2 text-xs leading-5 text-muted-foreground"><Snippet text={result.snippet} query={query} /></span>}
          </CommandItem>
        ))}
      </CommandList>
    </Command>
  )
}

export default function HelpSearch({ user }: { user: SessionUser }) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" aria-label={t('Search help')}
          className="text-muted-foreground shadow-none max-sm:size-8 sm:min-w-48">
          <Search />
          <span className="max-sm:hidden">{t('Search help')}</span>
          <kbd className="ml-auto rounded border bg-muted/50 px-1 text-xs max-sm:hidden">{formatKeys('Mod+K')}</kbd>
        </Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined} className="top-[12dvh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogTitle className="sr-only">{t('Search help')}</DialogTitle>
        <Results user={user} close={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}
