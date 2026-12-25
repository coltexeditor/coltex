import { useEffect, useId, useRef, useState, type RefObject } from 'react'
import { ChevronDown } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'
import { t } from '@/lib/i18n'
import { helpHref, type outline } from './outline'

type ContentsProps = {
  chapter: string
  headings: ReturnType<typeof outline>
  article: RefObject<HTMLElement | null>
}

export function Contents({ chapter, headings, article }: ContentsProps) {
  const [active, setActive] = useState('')
  const indicator = useId()
  const sidebar = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()

  useEffect(() => {
    const body = article.current
    const scroller = body?.closest('.overflow-y-auto')
    if (!body || !scroller) return

    // A hash change can cause ReactMarkdown to replace a heading. Resolve
    // against the live article, including when selecting the same URL twice.
    let destination: number | undefined
    let moving = false
    const onScroll = () => {
      const top = scroller.scrollTop
      // Several links can end at the same scroll position in short chapters.
      // The chapter entrance animation can shrink the maximum scroll offset
      // after navigation. Compare with the same clamped target as the browser.
      const maxTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
      if (destination !== undefined && Math.abs(top - Math.min(destination, maxTop)) < 1) {
        moving = false
        return
      }
      if (moving) return
      destination = undefined
      const limit = scroller.getBoundingClientRect().top + Math.min(150, scroller.clientHeight / 3)
      const elements = body.querySelectorAll('h2')
      let current = elements[0]
      for (const heading of elements) {
        if (heading.getBoundingClientRect().top > limit) break
        current = heading
      }
      if (top > 0 && top + scroller.clientHeight >= scroller.scrollHeight - 1) current = elements[elements.length - 1]
      setActive(current?.id ?? '')
    }
    const locate = (event?: Event) => {
      const [path, query] = location.hash.split('?')
      if (path !== helpHref(chapter) && !(path === '#/help' && chapter === 'getting-started')) return
      const anchor = new URLSearchParams(query).get('section')
      const target = Array.from(body.querySelectorAll('h2')).find(el => el.id === 'doc-' + anchor)
      const offset = target ? scroller.scrollTop + target.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 32 : 0
      destination = Math.max(0, Math.min(Math.round(offset), scroller.scrollHeight - scroller.clientHeight))
      moving = !!event && !reduced && Math.abs(scroller.scrollTop - destination) >= 1
      setActive(target?.id ?? body.querySelector('h2')?.id ?? '')
      scroller.scrollTo({ top: destination, behavior: moving ? 'smooth' : 'instant' })
    }
    const settle = () => {
      moving = false
      onScroll()
    }
    // Older browsers may not emit scrollend when a gesture interrupts the jump.
    const interrupt = () => { moving = false }
    locate()
    scroller.addEventListener('wheel', interrupt, { passive: true })
    scroller.addEventListener('touchstart', interrupt, { passive: true })
    scroller.addEventListener('pointerdown', interrupt)
    window.addEventListener('keydown', interrupt)
    window.addEventListener('hashchange', locate)
    window.addEventListener('help-locate', locate)
    scroller.addEventListener('scroll', onScroll, { passive: true })
    scroller.addEventListener('scrollend', settle)
    window.addEventListener('resize', settle)
    return () => {
      scroller.removeEventListener('wheel', interrupt)
      scroller.removeEventListener('touchstart', interrupt)
      scroller.removeEventListener('pointerdown', interrupt)
      window.removeEventListener('keydown', interrupt)
      window.removeEventListener('hashchange', locate)
      window.removeEventListener('help-locate', locate)
      scroller.removeEventListener('scroll', onScroll)
      scroller.removeEventListener('scrollend', settle)
      window.removeEventListener('resize', settle)
    }
  }, [article, chapter, reduced])

  useEffect(() => {
    // In a short window reveal the active link without moving the article.
    const panel = sidebar.current
    const link = panel?.querySelector('a[aria-current]')
    if (!panel || !link) return
    const { top, bottom } = link.getBoundingClientRect()
    const bounds = panel.getBoundingClientRect()
    if (top < bounds.top) panel.scrollTop += top - bounds.top
    else if (bottom > bounds.bottom) panel.scrollTop += bottom - bounds.bottom
  }, [active])

  function links(mobile: boolean) {
    return (
      <nav aria-label={t('On this page')} className="relative grid before:absolute before:inset-y-0 before:left-0.5 before:w-px before:bg-border">
        {headings.map(h => {
          const selected = active === 'doc-' + h.anchor
          return (
            <a key={h.anchor} href={helpHref(chapter, h.anchor)}
              aria-current={selected ? 'location' : undefined}
              onClick={event => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                const details = event.currentTarget.closest('details')
                if (details) details.open = false
                if (location.hash === event.currentTarget.hash) window.dispatchEvent(new Event('help-locate'))
              }}
              className="relative py-2 pr-1 pl-5 text-[14px] leading-5 text-muted-foreground hover:text-foreground aria-[current=location]:font-semibold aria-[current=location]:text-primary motion-safe:transition-colors">
              {selected && (
                <motion.span aria-hidden="true" className="absolute inset-y-1 left-0 w-[5px] rounded-full bg-primary"
                  layoutId={mobile || reduced ? undefined : indicator}
                  transition={{ duration: 0.22, ease: 'easeOut' }} />
              )}
              {h.title}
            </a>
          )
        })}
      </nav>
    )
  }
  return (
    <>
      <details className="group mx-auto mb-6 w-full max-w-3xl border-b pb-3 xl:hidden">
        <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium text-muted-foreground">
          {t('On this page')} <ChevronDown className="size-4 group-open:rotate-180" />
        </summary>
        <div className="mt-3">{links(true)}</div>
      </details>
      <aside className="order-last hidden w-52 shrink-0 xl:block">
        <div ref={sidebar} className="sticky top-8 max-h-[calc(100dvh-8rem)] overflow-y-auto">
          <div className="mb-3 text-sm font-semibold">{t('On this page')}</div>
          {links(false)}
        </div>
      </aside>
    </>
  )
}
