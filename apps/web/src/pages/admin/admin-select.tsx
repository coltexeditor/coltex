import { useId, type ReactNode } from 'react'
import { Field, FieldLabel } from '@/components/ui/field'
import { Select, SelectContent, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'

/** Keep the menu outside its field, including when a later option is selected. */
export function AdminSelect({ label, value, onChange, children, className }: {
  label: string
  value: string
  onChange: (value: string) => void
  children: ReactNode
  className?: string
}) {
  const id = useId()
  return (
    <Field className={cn('min-w-0 gap-1.5', className)}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} data-admin-trigger="" className="w-full min-w-0 rounded-md bg-card [&_[data-slot=select-value]]:truncate">
          <SelectValue />
        </SelectTrigger>
        <SelectContent data-admin-menu="" position="popper" side="bottom" align="start" collisionPadding={10}
          className="max-h-[min(16rem,var(--radix-select-content-available-height))] w-(--radix-select-trigger-width) max-w-[calc(100vw-1.5rem)] rounded-md [&_[role=option]]:wrap-anywhere">
          {children}
        </SelectContent>
      </Select>
    </Field>
  )
}
