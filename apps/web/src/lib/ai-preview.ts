import { StateEffect, StateField, type Range } from '@codemirror/state'
import { Decoration, EditorView, WidgetType } from '@codemirror/view'
import type { Hunk } from './hunks.ts'
import { t } from './i18n.ts'

/** Decorations only: a draft never enters the shared document, undo stack or compiler. */
export type DraftPreview = {
  base: string
  hunks: Hunk[]
  rejected: ReadonlySet<number>
  toggle: (id: number) => void
  busy: boolean
}
export const showDraft = StateEffect.define<DraftPreview | null>()

class Proposal extends WidgetType {
  private hunk: Hunk
  private draft: DraftPreview

  constructor(hunk: Hunk, draft: DraftPreview) {
    super()
    this.hunk = hunk
    this.draft = draft
  }

  toDOM() {
    const { id, lines } = this.hunk
    const rejected = this.draft.rejected.has(id)
    const block = document.createElement('div')
    block.className = 'cm-ai-preview'
    const button = document.createElement('button')
    button.type = 'button'
    button.disabled = this.draft.busy
    button.textContent = rejected ? t('Accept') : t('Reject')
    button.addEventListener('mousedown', e => e.preventDefault())
    button.addEventListener('click', () => this.draft.toggle(id))
    block.append(button)
    const additions = lines.filter(l => l.type === 'add')
    const text = document.createElement('span')
    text.textContent = rejected ? t('will be left out') : additions.length ? additions.map(l => l.text).join('\n') || ' ' : t('Delete')
    block.classList.toggle('cm-ai-muted', rejected || !additions.length)
    block.append(text)
    return block
  }
}

const field = StateField.define({
  create: () => Decoration.none,
  update(previous, tr) {
    const effect = tr.effects.find(e => e.is(showDraft))
    if (!effect) return tr.docChanged ? Decoration.none : previous
    const draft = effect.value
    const doc = tr.state.doc
    // Never map proposals onto unrelated lines after a concurrent edit. Apply still uses the server's three-way merge.
    if (!draft || doc.length !== draft.base.length || doc.toString() !== draft.base) return Decoration.none
    const ranges: Range<Decoration>[] = []
    for (const hunk of draft.hunks) {
      const removed = hunk.lines.filter(l => l.type === 'del')
      if (!draft.rejected.has(hunk.id)) {
        for (const line of removed) {
          ranges.push(Decoration.line({ class: 'cm-ai-removed' }).range(doc.line(line.oldLine!).from))
        }
      }
      const after = hunk.oldStart + removed.length
      const beforeLine = after <= doc.lines
      const pos = beforeLine ? doc.line(after).from : doc.length
      ranges.push(Decoration.widget({ widget: new Proposal(hunk, draft), block: true, side: beforeLine ? -1 : 1 }).range(pos))
    }
    return Decoration.set(ranges, true)
  },
  provide: f => EditorView.decorations.from(f),
})

export const draftPreview = [field, EditorView.baseTheme({
  '.cm-ai-removed': { background: 'var(--review-delete-bg)', textDecoration: 'line-through' },
  '.cm-ai-preview': {
    display: 'flow-root', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', padding: '4px 6px',
    background: 'color-mix(in oklch, var(--color-emerald-500) 15%, transparent)', color: 'var(--foreground)',
  },
  '.cm-ai-preview.cm-ai-muted': { background: 'var(--muted)', color: 'var(--muted-foreground)' },
  '.cm-ai-preview button': {
    float: 'right', marginLeft: '8px', padding: '2px 8px', cursor: 'pointer', borderRadius: '6px',
    border: '1px solid var(--border)', background: 'var(--card)', color: 'var(--foreground)', font: '500 13px/1.4 var(--font-sans)',
  },
  '.cm-ai-preview button:hover': { background: 'var(--accent)' },
})]
