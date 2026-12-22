import { useEffect, useRef } from 'react'
import { Search, X } from 'lucide-react'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { t } from '@/lib/i18n'

/** A local filter, never a shortcut inside another input, popup or editor. */
export function FilterInput({ label, value, onChange, onFirst }: {
  label: string
  value: string
  onChange: (query: string) => void
  onFirst: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const focus = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      if (e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable],[role=menu],[role=dialog],[role=alertdialog]')) return
      if (!input.current?.getClientRects().length || input.current.closest('[inert],[aria-hidden=true],[data-state=collapsed]')) return
      e.preventDefault()
      input.current.select()
    }
    window.addEventListener('keydown', focus)
    return () => window.removeEventListener('keydown', focus)
  }, [])

  return (
    <InputGroup className="bg-card">
      <InputGroupInput
        ref={input} placeholder={label} aria-label={label} aria-keyshortcuts="/" value={value}
        onChange={e => onChange(e.target.value)}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape') {
            e.preventDefault()
            if (value) onChange('')
            else input.current?.blur()
          } else if (e.key === 'ArrowDown' || e.key === 'Enter') {
            e.preventDefault()
            onFirst()
          }
        }}
      />
      <InputGroupAddon><Search /></InputGroupAddon>
      <InputGroupAddon align="inline-end">
        {value ? (
          <InputGroupButton size="icon-xs" aria-label={t('Clear search')} onClick={() => { onChange(''); input.current?.focus() }}>
            <X />
          </InputGroupButton>
        ) : <kbd className="rounded border px-1.5 text-xs max-md:hidden">/</kbd>}
      </InputGroupAddon>
    </InputGroup>
  )
}
