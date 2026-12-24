import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, BookOpen, PenLine, SquarePen, Wand2 } from 'lucide-react'
import type { AiQuote } from '@coltex/shared'
import { aiPick, quotesFit, useAiChat, useAiStatus, useSkillChat } from '@/lib/ai'
import { useAiAllowance } from '@/lib/ai-limits'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import {
  AgentActivity, AgentComposer, AllowanceWarning, FollowUp, Item, ModelPicker, QuoteTray,
  SessionStatus, Suggestions, ToolGroup, groupItems,
} from '@/components/AiPanel'
import { TurnRail } from '@/components/agent-turns'
import { confirmDialog } from '@/components/confirm'
import { Button } from '@/components/ui/button'
import { useComposerHeight } from '@/components/composer-height'

/** A single personal conversation. Skills are only saved explicitly from a draft card. */
export function SkillChat({ onSaved, prefill, back }: {
  onSaved: () => void
  prefill?: { text: string; key: number }
  back?: () => void
}) {
  const chat = useSkillChat()
  const { status, choose } = useAiStatus()
  const { state, error, busy } = useAiChat(chat)
  const [text, setText] = useState('')
  const [quotes, setQuotes] = useState<AiQuote[]>([])
  const box = useComposerHeight('skill-chat', text)
  const running = state?.running ?? false
  const allowance = useAiAllowance(running)
  const limited = !!allowance?.exceeded
  const starting = state?.items.length === 0 && !running
  const container = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const following = useRef(true)
  const turns = useMemo(() => state?.items.filter(i => i.kind === 'user') ?? [], [state?.items])
  const latest = turns.at(-1)?.id
  const activeTurn = running && !state?.pendingPrompt
  const entries = useMemo(() => groupItems(state?.items ?? [], activeTurn), [state?.items, activeTurn])
  const [narrow, setNarrow] = useState(true)
  const title = state?.title || turns[0]?.text || t('Agent')

  useLayoutEffect(() => {
    if (!prefill) return
    setText(prefill.text)
    box.ref.current?.focus()
  }, [prefill, box.ref])

  useLayoutEffect(() => { following.current = true }, [state?.id, latest])
  useLayoutEffect(() => {
    const el = scroller.current
    if (el && following.current) el.scrollTop = el.scrollHeight
  }, [state?.items, running])

  // The library and settings sidebar leave less room than the viewport suggests.
  useLayoutEffect(() => {
    const el = scroller.current!
    const panel = container.current!
    const observer = new ResizeObserver(() => {
      if (panel.clientWidth) setNarrow(panel.clientWidth < 540)
      if (following.current && el.clientHeight) el.scrollTop = el.scrollHeight
    })
    observer.observe(panel)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const submit = async () => {
    const trimmed = text.trim()
    if (!trimmed || running || busy || limited || !state) return
    const sent = await chat.send({ text: trimmed, preference: aiPick(status), quotes: quotes.length ? quotes : undefined })
    if (!sent) return
    setText(current => current === text ? '' : current)
    setQuotes(current => current.filter(q => !quotes.includes(q)))
  }

  const newChat = async () => {
    if (!await confirmDialog({ title: t('Delete this chat?'), description: title, confirmLabel: t('New chat'), destructive: true })) return
    if (await chat.reset()) {
      setText('')
      setQuotes([])
      box.ref.current?.focus()
    }
  }

  const suggestions = [
    { title: t('Help me write a skill for polishing my paper’s abstract.'), icon: PenLine },
    { title: t('Turn my target journal’s author guidelines into a skill.'), icon: BookOpen },
    { title: t('Look at my skills and suggest how to improve them.'), icon: Wand2 },
  ]

  return (
    <div ref={container} className="flex h-full min-h-0 flex-col bg-card">
      <header className="grid h-12 shrink-0 grid-cols-[1fr_minmax(0,2fr)_1fr] items-center gap-1 border-b border-border/65 px-2">
        {back && (
          <Button variant="ghost" size="sm" className="justify-self-start" onClick={back} aria-label={t('All skills')} title={t('All skills')}>
            <ArrowLeft />{!narrow && t('All skills')}
          </Button>
        )}
        <h2 className="col-start-2 truncate text-center text-sm font-semibold" title={title}>{title}</h2>
        <Button variant="ghost" size="sm" className="justify-self-end" aria-label={t('New chat')} title={t('New chat')}
          onClick={() => void newChat()} disabled={busy || running || !state?.items.length}>
          <SquarePen />{!narrow && t('New chat')}
        </Button>
      </header>

      <div className={cn('flex min-h-0 flex-1 flex-col', starting && 'justify-center pb-[4dvh]')}>
        {starting && (
          <div className="quiet-scrollbar min-h-0 overflow-y-auto px-3 py-5">
            <h2 className="mb-3 text-center text-lg font-semibold tracking-tight text-balance">{t('Create a skill with the AI agent')}</h2>
            <Suggestions actions={suggestions} onPick={prompt => {
              setText(prompt)
              box.ref.current?.focus()
            }} />
          </div>
        )}
        <div hidden={starting} className="relative min-h-0 flex-1">
          {turns.length > 1 && (
            <div className="pointer-events-none absolute inset-0 mx-auto max-w-[54rem]">
              <TurnRail key={state?.id} turns={turns} scroller={scroller} />
            </div>
          )}
          <div ref={scroller} tabIndex={0} onScroll={e => {
            const el = e.currentTarget
            following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 12
          }} className={cn('quiet-scrollbar h-full min-w-0 overflow-y-auto px-4 pt-5 pb-6 text-[15px] leading-relaxed [overflow-wrap:anywhere]',
            turns.length > 1 && (narrow ? 'pl-9' : 'px-9'))}>
            <div className="mx-auto max-w-3xl space-y-5">
              {entries.map(entry =>
                entry.kind === 'tools' ? (
                  <ToolGroup key={entry.id} items={entry.items} />
                ) : (
                  <Item key={entry.item.id} item={entry.item} footer={entry.footer}
                    onSaveSkill={async (body, replace) => {
                      await chat.saveSkill(entry.item.id, { ...body, replace })
                      onSaved()
                    }}
                  />
                ),
              )}
              <FollowUp scroller={scroller} onQuote={quote => {
                const next = [...quotes, quote]
                if (!quotesFit(next)) return
                setQuotes(next)
                box.ref.current?.focus()
              }} />
              {state?.running && <AgentActivity state={state} />}
            </div>
          </div>
        </div>
        <div className="mx-auto w-full max-w-[49.5rem] shrink-0 p-3 sm:pb-4">
          <AllowanceWarning allowance={allowance} />
          {error && <p role="alert" className="mb-2 text-sm wrap-anywhere text-destructive">{error}</p>}
          {quotes.length > 0 && <QuoteTray quotes={quotes} remove={index => setQuotes(current => current.filter((_, i) => i !== index))} />}
          <AgentComposer box={box} text={text} onChange={setText} focus running={running} disabled={!state || busy || limited}
            onSend={() => void submit()} onStop={() => void chat.abort()}
            placeholder={t('Describe the skill you want, or paste text to try a draft on…')}
            model={status && <ModelPicker allowance={allowance} status={status} onChoose={choose} />} />
          {status && <SessionStatus focus narrow={narrow} className="pt-2" status={status} state={state} />}
        </div>
      </div>
    </div>
  )
}
