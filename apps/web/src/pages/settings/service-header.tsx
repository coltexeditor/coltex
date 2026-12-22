import type { ReactNode } from 'react'
import { ServiceTile } from '@/components/service-icons'
import { Button } from '@/components/ui/button'
import { CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { t } from '@/lib/i18n'

export function ServiceHeader({ icon, name, description, status, active, retry, children }: {
  icon: ReactNode
  name: string
  description: string
  status?: string
  active: boolean
  retry?: () => void
  children: ReactNode
}) {
  return (
    <CardHeader className="flex flex-wrap items-center gap-3 sm:gap-5">
      <ServiceTile>{icon}</ServiceTile>
      <div className="grid min-w-0 flex-[1_1_min(16rem,70%)] gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <CardTitle className="font-semibold">{name}</CardTitle>
          <span role="status" className="flex min-w-0 items-center gap-1.5 text-xs wrap-anywhere text-muted-foreground">
            <span className={`size-1.5 shrink-0 rounded-full ${active ? 'bg-emerald-500' : 'bg-muted-foreground/50'}`} />
            {retry ? t('Unavailable') : status ?? t('Loading…')}
          </span>
        </div>
        <CardDescription className="text-xs leading-relaxed sm:text-sm">{description}</CardDescription>
      </div>
      <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
        {retry ? <Button variant="outline" size="sm" onClick={retry}>{t('Try again')}</Button> : children}
      </div>
    </CardHeader>
  )
}
