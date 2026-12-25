import { Children, isValidElement, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Check, Copy, Info, Link2, Terminal } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { copyText } from '@/lib/clipboard'
import { renderMath, useKatex } from '@/lib/katex'
import { Contents } from './contents'
import { helpHref, outline } from './outline'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { t } from '@/lib/i18n'
import { keyParts } from '@/lib/platform'
import { cn } from '@/lib/utils'

/** Copy exactly the contents of the fenced code block. */
function textOf(children: ReactNode): string {
  return Children.toArray(children)
    .map(child => (typeof child === 'string' || typeof child === 'number' ? String(child) : isValidElement<{ children?: ReactNode }>(child) ? textOf(child.props.children) : ''))
    .join('')
}

/** Code spans that are keys (`Mod+S`, `Ctrl+Space`, `Esc`) are drawn as keys, for this system (Mod is ⌘ on a Mac, Ctrl elsewhere). */
const KEY = /^(?:Ctrl|Alt|Shift|Cmd|Mod|Esc|Tab|Enter|F\d{1,2}|[⌘⇧⌥↩])/

function Keys({ text }: { text: string }) {
  // "Mod+Shift+F" → three keys (⌘ ⇧ F on a Mac); "⌘S" stays one.
  const parts = keyParts(text)
  return (
    <span className="inline-flex items-center gap-0.5 align-baseline whitespace-nowrap">
      {parts.map((part, i) => (
        <kbd
          key={i}
          className="rounded border border-b-2 bg-muted/50 px-1.5 font-sans text-[0.8em] leading-[1.55] font-medium text-foreground"
        >
          {part}
        </kbd>
      ))}
    </span>
  )
}

const components: Components = {
  h1: ({ node: _node, ...props }) => <h1 className="text-[26px] leading-tight font-semibold tracking-tight text-foreground sm:text-[32px]" {...props} />,
  h3: ({ node: _node, ...props }) => <h3 className="mt-8 text-[17px] font-semibold tracking-tight text-foreground" {...props} />,
  p: ({ node: _node, ...props }) => <p className="mt-4 leading-7" {...props} />,
  ul: ({ node: _node, ...props }) => <ul className="mt-4 list-disc space-y-2.5 pl-5 leading-7 marker:text-muted-foreground" {...props} />,
  ol: ({ node: _node, ...props }) => <ol className="mt-4 list-decimal space-y-2.5 pl-5 leading-7 marker:text-muted-foreground" {...props} />,
  li: ({ node: _node, ...props }) => <li className="pl-1 [&>p]:mt-0 [&>ul]:mt-2 [&>ol]:mt-2" {...props} />,
  strong: ({ node: _node, ...props }) => <strong className="font-semibold text-foreground" {...props} />,
  code: ({ node: _node, children, className, ...props }) => {
    const text = String(children ?? '')
    if (className || text.includes('\n')) return <code className={cn('font-mono', className)}>{children}</code>
    if (KEY.test(text) && text.length <= 24) return <Keys text={text} />
    return (
      <code className="rounded border border-border/70 bg-muted/60 px-1.5 py-px font-mono text-[0.86em] text-foreground" {...props}>
        {children}
      </code>
    )
  },
  pre: ({ children, node }) => {
    const code = node?.children[0]
    const language = code?.type === 'element' ? String(code.properties.className ?? '').replace(/^language-/, '') : ''
    return <Example language={language} source={textOf(children).replace(/\n$/, '')} />
  },
  blockquote: ({ node: _node, children }) => (
    <div className="mt-6 flex gap-3 rounded-r-lg border-l-[3px] border-primary/75 bg-primary/[0.055] px-4 py-3.5 text-[15px] [&_p]:mt-0 [&_p]:leading-6">
      <Info className="mt-0.5 size-[18px] shrink-0 text-primary" />
      <div className="min-w-0 leading-7">{children}</div>
    </div>
  ),
  table: ({ node: _node, ...props }) => (
    <div className="mt-6 overflow-x-auto rounded-lg border [&_td+td_code]:[overflow-wrap:anywhere]">
      <table className="w-full border-collapse text-sm" {...props} />
    </div>
  ),
  thead: ({ node: _node, ...props }) => <thead className="bg-muted/60" {...props} />,
  th: ({ node: _node, ...props }) => <th className="px-4 py-3 text-left font-semibold text-foreground" {...props} />,
  td: ({ node: _node, ...props }) => <td className="border-t px-4 py-3 align-top leading-6" {...props} />,
  hr: () => <hr className="my-8 border-border" />,
}

function CopyButton({ source, link = false }: { source: string; link?: boolean }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1800)
    return () => clearTimeout(timer)
  }, [copied])
  const label = link ? t('Copy link') : t('Copy')
  const button = (
    <Button variant="ghost" size={link ? 'icon-sm' : 'sm'} aria-label={label}
      className={cn('shrink-0 text-muted-foreground', link
        ? 'pointer-fine:opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
        : 'h-7 gap-1.5 px-2 text-xs', copied && 'text-primary')}
      onClick={async () => {
        const value = link ? new URL(source, location.href).href : source
        if (await copyText(value)) setCopied(true)
        else toast.error('Could not copy to clipboard')
      }}>
      {copied ? <Check /> : link ? <Link2 /> : <Copy />}
      <span className={cn('grid', link && 'sr-only')} aria-live="polite">
        {!link && <span aria-hidden className="invisible col-start-1 row-start-1">{t('Copied')}</span>}
        <span className="col-start-1 row-start-1">{copied ? t('Copied') : label}</span>
      </span>
    </Button>
  )
  if (!link) return button
  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent>{copied ? t('Copied') : label}</TooltipContent>
    </Tooltip>
  )
}

function Example({ source, language }: { source: string; language: string }) {
  const math = source.trim().match(/^\\\[\s*([\s\S]+?)\s*\\\]$/)?.[1]
  const katex = useKatex(!!math)
  const header = 'flex h-10 items-center gap-2 border-b bg-muted/50 pl-4 pr-2 text-xs font-medium text-muted-foreground'
  return (
    <div className="@container mt-5 overflow-hidden rounded-lg border bg-card">
      <div className={cn('grid', math && '@lg:grid-cols-2')}>
        <div className="min-w-0">
          <div className={header}>
            {language === 'sh' && <Terminal className="size-4" />}
            {language === 'latex' ? 'LaTeX' : language}
            <div className="ml-auto"><CopyButton source={source} /></div>
          </div>
          <pre className="overflow-x-auto bg-muted/20 px-4 py-3.5 font-mono text-[14px] leading-6 text-foreground"><code>{source}</code></pre>
        </div>
        {math && (
          <div className="flex min-w-0 flex-col border-t @lg:border-t-0 @lg:border-l">
            <div className={header}>{t('Preview')}</div>
            <div className="grid min-h-20 flex-1 place-items-center overflow-x-auto px-3 text-base text-foreground">
              {katex && <div dangerouslySetInnerHTML={{ __html: renderMath(katex, math, true) }} />}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export function DocView({ markdown, chapter, sections, footer }: {
  markdown: string
  chapter: string
  sections: { id: string }[]
  footer?: ReactNode
}) {
  const headings = useMemo(() => outline(chapter, markdown), [chapter, markdown])
  const article = useRef<HTMLElement>(null)
  // Keep the heading components mounted as the URL changes within a chapter.
  const renderers = useMemo<Components>(() => ({
    ...components,
    h2: ({ node, children }) => {
      const index = headings.findIndex(h => h.offset === node?.position?.start.offset)
      const anchor = headings[index]?.anchor
      const step = chapter === 'getting-started' && anchor && anchor !== 'next'
      return (
        <h2 id={'doc-' + anchor} className={cn(
          'group flex items-center gap-3 text-xl leading-snug font-semibold tracking-tight text-foreground sm:text-[22px]',
          index === 0 ? 'mt-9' : 'relative mt-14 before:absolute before:inset-x-0 before:-top-7 before:border-t before:border-border sm:mt-16 sm:before:-top-8',
        )}>
          {step && <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-semibold text-primary">{index + 1}</span>}
          <span>{children}</span>
          <CopyButton source={helpHref(chapter, anchor)} link />
        </h2>
      )
    },
    a: ({ node: _node, ...props }) => {
      const id = props.href?.match(/^#\/help\/([^?]+)/)?.[1]
      if (id && !sections.some(s => s.id === id)) return <>{props.children}</>
      const external = !props.href?.startsWith('#')
      return <a {...props} target={external ? '_blank' : undefined} rel={external ? 'noopener noreferrer' : undefined}
        className="font-medium text-primary underline decoration-primary/35 underline-offset-4 hover:decoration-current" />
    },
  }), [chapter, headings, sections])
  return (
    <div className="mx-auto flex max-w-6xl flex-col sm:pt-2 xl:flex-row xl:justify-center xl:gap-14 2xl:gap-20">
      <Contents article={article} chapter={chapter} headings={headings} />
      <article ref={article} className="mx-auto w-full min-w-0 max-w-3xl pb-12 text-[15px] text-foreground/90 [overflow-wrap:anywhere] sm:text-[16px] xl:mx-0 [&>h1+p]:mt-3 [&>h1+p]:leading-7 [&>h1+p]:text-muted-foreground sm:[&>h1+p]:text-[17px] [&>h2+p]:mt-3">
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={renderers}>{markdown}</ReactMarkdown>
        {footer}
      </article>
    </div>
  )
}
