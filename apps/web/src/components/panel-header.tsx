import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { t } from '../lib/i18n.ts'
import { Button } from './ui/button.tsx'

export function PanelHeader({ title, preview, onClose, leading, children }: { title?: string; preview?: string; leading?: ReactNode; onClose?: () => void; children?: ReactNode }) {
  return (
    <header className="@container/panel relative flex h-panel-bar shrink-0 items-center gap-1 border-b bg-card px-2">
      {title || preview ? (
        <>
          {preview ? (
            <span role="tooltip" className="mr-auto ml-1 line-clamp-2 text-xs leading-4 wrap-anywhere text-muted-foreground">{preview}</span>
          ) : (
            <h2 title={title} className={onClose ? 'mr-auto ml-1 truncate text-sm font-semibold' : 'mr-auto ml-1 line-clamp-2 text-sm leading-4 font-semibold wrap-anywhere'}>{title}</h2>
          )}
          {children}
        </>
      ) : (
        <>
          <div className="flex min-w-7 flex-1 items-center">{leading}</div>
          <div className="flex min-w-0 items-center justify-center gap-1">{children}</div>
          <div className="min-w-7 flex-1" />
        </>
      )}
      {onClose && <Button variant="ghost" size="icon-sm" className={title ? 'text-muted-foreground' : 'absolute right-2 text-muted-foreground'} onClick={onClose} aria-label={t('Close')} title={t('Close')}>
        <X />
      </Button>}
    </header>
  )
}
