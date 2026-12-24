import { memo, useMemo, useRef, type ComponentProps, type ReactNode } from 'react'
import { ScrollArea } from 'radix-ui'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import { renderMath, useKatex, type KatexModule } from '../lib/katex.ts'
import { cn } from '../lib/utils.ts'
import { Copy } from 'lucide-react'
import { toast } from 'sonner'
import { copyText } from '../lib/clipboard.ts'
import { t } from '../lib/i18n.ts'

const HAS_MATH = /\$|\\\(|\\\[/
const REMARK_PLUGINS: ComponentProps<typeof ReactMarkdown>['remarkPlugins'] = [remarkGfm, [remarkMath, { singleDollarTextMath: true }]]

/**
 * Models often write \(…\) and \[…\] instead of $…$ and $$…$$, which is all
 * remark-math knows, and $$…$$ on one line inside a paragraph, which it takes
 * for inline maths. Rewrite both so display maths is a block of its own,
 * leaving code spans and fences alone.
 */
export function normalizeMathDelimiters(text: string): string {
  if (!/\$\$|\\\(|\\\[/.test(text)) return text
  return text
    .split(/(```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]*`)/)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part
            .replace(/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]/g, (_, a?: string, b?: string) => `\n\n$$\n${(a ?? b ?? '').trim()}\n$$\n\n`)
            .replace(/\\\(([\s\S]+?)\\\)/g, (_, tex: string) => `$${tex.trim()}$`),
    )
    .join('')
}

export type InlineReference = (code: string) => ReactNode

function CopyBlock({ children, source, language }: { children: ReactNode; source?: string; language?: string }) {
  const content = useRef<HTMLDivElement>(null)
  const copy = async () => {
    // Code and display math use the parser's source, never the wrapped or typeset DOM.
    const text = source ?? content.current?.innerText ?? ''
    if (await copyText(text)) toast.success(t('Copied'))
    else toast.error('Copy failed')
  }
  const code = language !== undefined
  return (
    <div className={cn('min-w-0', code ? 'overflow-hidden rounded-md bg-slate-900 text-slate-100 dark:bg-black/40 dark:ring-1 dark:ring-border' : 'flex flex-row-reverse items-start gap-1')}>
      <div className={cn('flex shrink-0 items-center justify-end gap-2 text-xs select-none', code ? 'px-2 py-1' : 'text-muted-foreground')}>
        {language && <span className="mr-auto truncate font-mono opacity-75">{language}</span>}
        <button type="button" aria-label={t('Copy block')} title={t('Copy block')} onClick={() => void copy()}
          className="flex shrink-0 items-center gap-1.5 rounded px-1.5 py-1 opacity-80 hover:bg-current/10 hover:opacity-100">
          <Copy className="size-3.5" />{code && t('Copy')}
        </button>
      </div>
      <div className="min-w-0 flex-1" ref={content}>{children}</div>
    </div>
  )
}

function components(katex: KatexModule | undefined, reference?: InlineReference, copyBlocks?: boolean): Components {
  const math = (tex: string, display: boolean) =>
    katex ? (
      <span className={display ? 'my-2 block overflow-x-auto py-1' : undefined} dangerouslySetInnerHTML={{ __html: renderMath(katex, tex, display) }} />
    ) : (
      <code className="rounded bg-muted px-1 font-mono text-[0.85em]">{tex}</code>
    )
  return {
    // remark-math hands maths over as code with these classes.
    code({ className, children, node: _node, ...rest }) {
      const text = String(children ?? '')
      if (className?.includes('math-display')) return math(text, true)
      if (className?.includes('math-inline')) return math(text, false)
      const block = className?.startsWith('language-') || text.includes('\n')
      return block ? (
        <code className={cn('font-mono', className)} {...rest}>
          {children}
        </code>
      ) : (
        <code className="rounded bg-muted px-1 font-mono text-[0.85em]" {...rest}>
          {reference?.(text) ?? children}
        </code>
      )
    },
    pre({ children, node, ...rest }) {
      // A display-maths "code block" is already rendered by `code`; don't box it.
      const inner = node?.children[0]
      const cls = inner && 'properties' in inner ? String((inner.properties as { className?: string[] }).className ?? '') : ''
      const display = cls.includes('math-display')
      if (copyBlocks && inner?.type === 'element') {
        const source = inner.children.map(c => c.type === 'text' ? c.value : '').join('')
        return display ? (
          <CopyBlock source={source}>{children}</CopyBlock>
        ) : (
          <CopyBlock source={source} language={cls.match(/language-([^, ]+)/)?.[1] ?? ''}>
            <pre className="overflow-x-auto px-2.5 pb-2.5 font-mono text-xs leading-relaxed" {...rest}>{children}</pre>
          </CopyBlock>
        )
      }
      if (display) return <>{children}</>
      return (
        <pre
          className="overflow-x-auto rounded-md bg-slate-900 p-2.5 font-mono text-xs leading-relaxed text-slate-100 dark:bg-black/40 dark:ring-1 dark:ring-border"
          {...rest}
        >
          {children}
        </pre>
      )
    },
    a: ({ node: _node, ...props }: ComponentProps<'a'> & { node?: unknown }) => (
      <a {...props} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2" />
    ),
    ul: ({ node: _node, ...props }) => <ul className="list-disc space-y-1 pl-5" {...props} />,
    ol: ({ node: _node, ...props }) => <ol className="list-decimal space-y-1 pl-5" {...props} />,
    h1: ({ node: _node, ...props }) => <h3 className="text-base font-semibold" {...props} />,
    h2: ({ node: _node, ...props }) => <h3 className="text-base font-semibold" {...props} />,
    h3: ({ node: _node, ...props }) => <h4 className="font-semibold" {...props} />,
    h4: ({ node: _node, ...props }) => <h5 className="font-semibold" {...props} />,
    blockquote({ node, ...props }) {
      const quote = <blockquote className="border-l-2 pl-3 text-muted-foreground" {...props} />
      // Compound quotes have their own inner copy actions.
      return copyBlocks && node?.children.every(c => c.type !== 'element' || c.tagName === 'p')
        ? <CopyBlock>{quote}</CopyBlock> : quote
    },
    table: ({ node: _node, ...props }) => (
      <ScrollArea.Root type="auto" className="@container min-w-0 has-[[data-orientation=horizontal]]:pb-3">
        <ScrollArea.Viewport className="w-full">
          <table className="w-full border-collapse text-xs wrap-anywhere" {...props} />
        </ScrollArea.Viewport>
        <ScrollArea.Scrollbar orientation="horizontal" className="group/table flex h-3 touch-none flex-col py-0.5 select-none">
          <ScrollArea.Thumb className="flex-1 cursor-grab rounded-full bg-muted-foreground/40 group-hover/table:bg-muted-foreground/65 active:cursor-grabbing" />
        </ScrollArea.Scrollbar>
      </ScrollArea.Root>
    ),
    th: ({ node: _node, ...props }) => <th className="border px-2 py-1 text-left font-semibold" {...props} />,
    td: ({ node: _node, ...props }) => <td className="border px-2 py-1 align-top" {...props} />,
    hr: () => <hr className="border-border" />,
  }
}

/**
 * Assistant replies: Markdown (GitHub flavour) with LaTeX maths typeset by
 * KaTeX. Raw HTML in the text is never rendered.
 */
export const Markdown = memo(function Markdown({ text, className, reference, copyBlocks }: { text: string; className?: string; reference?: InlineReference; copyBlocks?: boolean }) {
  const katex = useKatex(HAS_MATH.test(text))
  const source = useMemo(() => normalizeMathDelimiters(text), [text])
  const parts = useMemo(() => components(katex, reference, copyBlocks), [katex, reference, copyBlocks])
  return (
    <div className={cn('space-y-2 break-words leading-relaxed [&_li>p]:my-0', className)}>
      <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={parts}>
        {source}
      </ReactMarkdown>
    </div>
  )
})
