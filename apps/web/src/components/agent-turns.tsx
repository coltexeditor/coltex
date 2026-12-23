import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { List } from 'lucide-react'
import type { AiItem } from '@coltex/shared'
import { t } from '../lib/i18n.ts'
import { cn } from '../lib/utils.ts'
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover.tsx'

type Turn = Extract<AiItem, { kind: 'user' }>
const preview = (turn: Turn) => [turn.skill && '/' + turn.skill, turn.text || turn.attachments.join(', ')].filter(Boolean).join(' ')

/** The entire saved transcript is mounted. Anchor by message ID, independent
 * of the number of tool steps or how many replies a turn contains. */
export function TurnRail({ turns, scroller, onPreview }: { onPreview: (text?: string) => void; turns: Turn[]; scroller: RefObject<HTMLDivElement | null> }) {
  const [active, setActive] = useState(turns.length - 1)
  const [capacity, setCapacity] = useState(10)
  const [open, setOpen] = useState(false)
  const nodes = useRef<HTMLElement[]>([])
  const pinned = useRef<{ index: number; top: number } | undefined>(undefined)
  const last = turns.at(-1)?.id
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    nodes.current = Array.from(el.querySelectorAll<HTMLElement>('[data-agent-turn]'))
    pinned.current = undefined
    const update = () => {
      if (pinned.current && Math.abs(el.scrollTop - pinned.current.top) < 1) return
      pinned.current = undefined
      const y = el.getBoundingClientRect().top + Math.min(64, el.clientHeight * 0.2)
      const bottom = el.scrollHeight - el.clientHeight - el.scrollTop <= 2
      setActive(bottom ? nodes.current.length - 1 : Math.max(0, nodes.current.findLastIndex(n => n.getBoundingClientRect().top <= y)))
    }
    const observer = new ResizeObserver(() => {
      setCapacity(Math.max(1, Math.min(18, Math.floor((el.clientHeight - 36) / 15))))
      update()
    })
    observer.observe(el)
    el.addEventListener('scroll', update, { passive: true })
    update()
    return () => {
      onPreview()
      observer.disconnect()
      el.removeEventListener('scroll', update)
    }
  }, [last, scroller, onPreview])

  const jump = (index: number) => {
    const node = nodes.current[index]
    const el = scroller.current
    if (!node || !el) return
    el.scrollTop += node.getBoundingClientRect().top - el.getBoundingClientRect().top - 12
    pinned.current = { index, top: el.scrollTop }
    setActive(index)
    setOpen(false)
  }
  const start = Math.max(0, Math.min(turns.length - capacity, active - Math.floor(capacity / 2)))
  return (
    <nav aria-label={t('Conversation turns')} className="pointer-events-none absolute inset-y-0 left-0 z-10 flex w-5 flex-col items-center justify-center overflow-hidden">
      {turns.length > capacity && (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger className="pointer-events-auto grid h-6 w-5 shrink-0 place-items-center text-muted-foreground hover:text-primary" aria-label={t('Conversation turns')}>
            <List className="size-3.5" />
          </PopoverTrigger>
          <PopoverContent side="right" collisionPadding={8} className="max-h-[min(22rem,var(--radix-popover-content-available-height))] max-w-[calc(100vw-2rem)] gap-0.5 overflow-y-auto overscroll-contain p-1">
            {turns.map((turn, index) => (
              <button type="button" key={turn.id} onClick={() => jump(index)} aria-current={index === active}
                className="flex shrink-0 gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-muted aria-current:bg-accent">
                <span className="text-muted-foreground tabular-nums">{index + 1}</span>
                <span className="line-clamp-2 wrap-anywhere">{preview(turn)}</span>
              </button>
            ))}
          </PopoverContent>
        </Popover>
      )}
      {turns.slice(start, start + capacity).map((turn, offset) => {
        const index = start + offset
        const label = `${index + 1} · ${preview(turn).slice(0, 120)}`
        return (
          <button key={turn.id} type="button" className="group pointer-events-auto grid h-[15px] w-5 shrink-0 place-items-center focus-visible:ring-1 focus-visible:ring-inset"
            aria-label={label} aria-current={index === active}
            onPointerEnter={() => onPreview(label)} onPointerLeave={() => onPreview()}
            onFocus={() => onPreview(label)} onBlur={() => onPreview()}
            onClick={() => { onPreview(); jump(index) }}>
            <span className={cn('h-0.5 rounded transition-colors group-hover:bg-primary', active === index ? 'w-3 bg-primary' : 'w-2 bg-muted-foreground/40')} />
          </button>
        )
      })}
    </nav>
  )
}
