import { useEffect, useState, type FormEvent } from 'react'
import { compactTokens } from '../lib/ai-limits.ts'
import { MessageSquare, Pencil, Trash2 } from 'lucide-react'
import type { AiConversation, AiSessionState } from '@coltex/shared'
import { confirmDialog } from './confirm.tsx'
import { Badge } from './ui/badge.tsx'
import { Button } from './ui/button.tsx'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog.tsx'
import { Input } from './ui/input.tsx'
import { Skeleton } from './ui/skeleton.tsx'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip.tsx'
import { timeAgo } from '../lib/format.ts'
import { intlLocale, plural, t } from '../lib/i18n.ts'
import { cn } from '../lib/utils.ts'

/** 12.3k, 200k, 1M: token counts, the same in every language. */
export const tokens = compactTokens

/** How much of the model's context the conversation takes: a ring and the numbers. */
export function ContextMeter({ used, window, cache, outputRate }: {
  used: number | null
  window: number | null
  cache: AiSessionState['lastRequestCache']
  outputRate: AiSessionState['lastRequestOutputRate']
}) {
  const locale = intlLocale()
  const share = used === null || !window ? null : Math.min(1, used / window)
  const tone = share === null ? 'text-muted-foreground' : share >= 0.9 ? 'text-destructive' : share >= 0.7 ? 'text-amber-600 dark:text-amber-400' : 'text-primary'
  const r = 6
  const circumference = 2 * Math.PI * r
  const usage = !window
    ? used === null ? t('Unavailable') : t('Context: {used} tokens', { used: used.toLocaleString(locale) })
    : used === null
      ? t('Context window: {window} tokens', { window: window.toLocaleString(locale) })
      : t('Context: {used} of {window} tokens ({share}%)', { used: used.toLocaleString(locale), window: window.toLocaleString(locale), share: Math.round((share ?? 0) * 100) })
  return (
    <Tooltip disableHoverableContent>
      <TooltipTrigger asChild>
        <span tabIndex={0} className="flex shrink-0 items-center gap-1.5 tabular-nums" aria-label={t('Context')}>
          <svg viewBox="0 0 16 16" className={cn('size-3.5 -rotate-90', tone)} aria-hidden>
            <circle cx="8" cy="8" r={r} fill="none" stroke="currentColor" strokeOpacity={0.2} strokeWidth="2.5" />
            {share !== null && (
              <circle cx="8" cy="8" r={r} fill="none" stroke="currentColor" strokeWidth="2.5" strokeDasharray={`${share * circumference} ${circumference}`} strokeLinecap="round" />
            )}
          </svg>
          {used === null ? '—' : tokens(used)}{window ? ` / ${tokens(window)}` : ''}
        </span>
      </TooltipTrigger>
      <TooltipContent side="right" sideOffset={8} collisionPadding={8} className="pointer-events-none grid gap-1 py-2 tabular-nums">
        <span>{usage}</span>
        <span className="mt-0.5 border-t border-current/25 pt-1.5 font-medium">{t('Last model request')}</span>
        <span className="flex justify-between gap-4">
          <span>{t('Avg. output (incl. wait)')}</span>
          <span>{outputRate && outputRate > 0 && Number.isFinite(outputRate)
            ? `${outputRate.toLocaleString(locale, outputRate < 1 ? { maximumSignificantDigits: 2 } : { maximumFractionDigits: 1 })} tok/s`
            : t('Unavailable')}</span>
        </span>
        <span className="flex justify-between gap-4">
          <span>{t('Cache hits')}</span>
          <span>{cache ? t('{n} tokens', { n: cache.read.toLocaleString(locale) }) : t('Unavailable')}</span>
        </span>
        <span className="flex justify-between gap-4">
          <span>{t('Cache hit rate')}</span>
          <span>{cache ? (cache.read / cache.input).toLocaleString(locale, { style: 'percent', maximumFractionDigits: 2 }) : t('Unavailable')}</span>
        </span>
      </TooltipContent>
    </Tooltip>
  )
}

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  list: () => Promise<AiConversation[]>
  onPick: (id: string) => void
  onRename: (id: string, title: string) => Promise<void>
  onDelete: (id: string) => Promise<void>
}

/** This project's previous chats (the person's own): open one, rename or delete it. */
export function ChatsDialog({ open, onOpenChange, list, onPick, onRename, onDelete }: Props) {
  const [chats, setChats] = useState<AiConversation[]>()
  const [editing, setEditing] = useState<string>()
  const [title, setTitle] = useState('')
  const [query, setQuery] = useState('')
  const filtered = chats?.filter(c => c.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  const reload = () => list().then(setChats, () => setChats([]))
  useEffect(() => {
    if (!open) return
    setQuery('')
    setChats(undefined)
    setEditing(undefined)
    void reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const save = async (e: FormEvent, id: string) => {
    e.preventDefault()
    if (title.trim()) await onRename(id, title.trim())
    setEditing(undefined)
    await reload()
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[min(36rem,85vh)] flex-col gap-3 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('Agent chats')}</DialogTitle>
        </DialogHeader>
        <Input type="search" value={query} placeholder={t('Search chats…')} aria-label={t('Search chats…')}
          onChange={e => { setQuery(e.target.value); setEditing(undefined) }} />
        <div className="-mx-2 min-h-0 flex-1 overflow-y-auto">
          {filtered?.length === 0 && !!chats?.length && <p className="py-6 text-center text-sm text-muted-foreground">{t('No results')}</p>}
          {!chats && (
            <div className="grid gap-2 px-2">
              {Array.from({ length: 3 }, (_, i) => (
                <Skeleton key={i} className="h-12" />
              ))}
            </div>
          )}
          {chats?.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">{t('No chats yet.')}</p>}
          <ul className="grid gap-0.5">
            {filtered?.map(c => (
              <li key={c.id} className="group flex min-w-0 items-center gap-1 rounded-md px-2 hover:bg-muted/60">
                {editing === c.id ? (
                  <form className="flex flex-1 items-center gap-2 py-1.5" onSubmit={e => void save(e, c.id)}>
                    <Input value={title} onChange={e => setTitle(e.target.value)} autoFocus maxLength={120} className="h-8" onKeyDown={e => e.key === 'Escape' && (e.stopPropagation(), setEditing(undefined))} />
                    <Button type="submit" size="sm">
                      {t('Save')}
                    </Button>
                  </form>
                ) : (
                  <>
                    <button
                      type="button"
                      className="flex min-w-0 flex-1 items-center gap-2.5 py-2 text-left"
                      onClick={() => {
                        onOpenChange(false)
                        if (!c.current) onPick(c.id)
                      }}
                    >
                      <MessageSquare className="size-4 shrink-0 text-muted-foreground" />
                      <span className="grid min-w-0 flex-1">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="min-w-0 text-sm font-medium wrap-anywhere">{c.title}</span>
                          {c.current && (
                            <Badge variant="secondary" className="shrink-0 font-normal">
                              {t('Current')}
                            </Badge>
                          )}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {plural(c.messages, '{n} message', '{n} messages')} · {timeAgo(c.updatedAt)}
                        </span>
                      </span>
                    </button>
                    <div className="flex shrink-0 text-muted-foreground">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button variant="ghost" size="icon-sm" aria-label={t('Rename')} onClick={() => (setEditing(c.id), setTitle(c.title))}>
                            <Pencil />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>{t('Rename')}</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={t('Delete')}
                            onClick={async () => {
                              const ok = await confirmDialog({
                                title: t('Delete this chat?'),
                                description: c.title,
                                confirmLabel: t('Delete'),
                                destructive: true,
                              })
                              if (!ok) return
                              await onDelete(c.id)
                              await reload()
                            }}
                          >
                            <Trash2 />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>{t('Delete')}</TooltipContent>
                      </Tooltip>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      </DialogContent>
    </Dialog>
  )
}
