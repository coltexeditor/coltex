import { useState } from 'react'
import { toast } from 'sonner'
import { Check } from 'lucide-react'
import { setAccountLocale, useTheme, type ThemeChoice } from '@/lib/theme'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { LOCALES, t, tk, useLocale, type Locale } from '@/lib/i18n'
import { cn } from '@/lib/utils'

/** The colours of each theme's miniature: page, panels, text lines and accent (its tokens in index.css). */
type Palette = { bg: string; panel: string; line: string; primary: string }

const PALETTES: Record<ThemeChoice, Palette> = {
  light: { bg: 'oklch(0.985 0.003 247)', panel: 'oklch(1 0 0)', line: 'oklch(0 0 0 / 10%)', primary: 'oklch(0.585 0.215 257)' },
  dark: { bg: 'oklch(0.235 0.014 262)', panel: 'oklch(0.27 0.016 262)', line: 'oklch(1 0 0 / 15%)', primary: 'oklch(0.66 0.19 255)' },
  forest: { bg: 'oklch(0.982 0.004 160)', panel: 'oklch(1 0 0)', line: 'oklch(0 0 0 / 10%)', primary: 'oklch(0.549 0.145 151)' },
  moss: { bg: 'oklch(0.235 0.013 165)', panel: 'oklch(0.27 0.015 165)', line: 'oklch(1 0 0 / 15%)', primary: 'oklch(0.63 0.15 150)' },
  lavender: { bg: 'oklch(0.984 0.005 300)', panel: 'oklch(1 0 0)', line: 'oklch(0 0 0 / 10%)', primary: 'oklch(0.56 0.2 293)' },
  plum: { bg: 'oklch(0.235 0.018 300)', panel: 'oklch(0.27 0.02 300)', line: 'oklch(1 0 0 / 15%)', primary: 'oklch(0.68 0.17 295)' },
}

// Light themes on the first row, their dark counterparts under them.
const THEMES = [
  { id: 'light', label: tk('Light') },
  { id: 'forest', label: tk('Forest') },
  { id: 'lavender', label: tk('Lavender') },
  { id: 'dark', label: tk('Dark') },
  { id: 'moss', label: tk('Moss') },
  { id: 'plum', label: tk('Plum') },
] as const

/** A miniature of the console in the given theme, so the choice is visual. */
function Preview({ palette }: { palette: Palette }) {
  const line = { background: palette.line }
  return (
    <div className="flex h-full min-h-20 w-full gap-1.5 overflow-hidden rounded-md p-1.5" style={{ background: palette.bg }}>
      <div className="w-1/4 rounded-sm p-1" style={{ background: palette.panel }}>
        <div className="mb-1 h-1.5 w-3/4 rounded-full" style={{ background: palette.primary }} />
        <div className="mb-1 h-1 w-full rounded-full" style={line} />
        <div className="h-1 w-2/3 rounded-full" style={line} />
      </div>
      <div className="flex-1 rounded-sm p-1.5" style={{ background: palette.panel }}>
        <div className="mb-1.5 h-1.5 w-1/2 rounded-full" style={line} />
        <div className="mb-1 h-1 w-full rounded-full" style={line} />
        <div className="mb-1 h-1 w-5/6 rounded-full" style={line} />
        <div className="h-1 w-2/3 rounded-full" style={line} />
      </div>
    </div>
  )
}

export function AppearanceSettingsPage() {
  const { theme, setTheme } = useTheme()
  const locale = useLocale()
  const [saving, setSaving] = useState(false)
  async function chooseLanguage(next: Locale) {
    setSaving(true)
    try {
      await setAccountLocale(next)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div className="grid grid-cols-1 gap-5 md:gap-6 xl:grid-cols-[1.05fr_1fr]">
        <Card data-setting="theme" className="@container min-w-0">
          <CardHeader>
            <CardTitle>{t('Theme')}</CardTitle>
          </CardHeader>
          <CardContent className="grid flex-1 grid-cols-2 gap-4 @md:grid-cols-3">
            {THEMES.map(x => (
              <button
                key={x.id}
                type="button"
                onClick={() => setTheme(x.id)}
                aria-pressed={theme === x.id}
                className={cn(
                  'flex min-w-0 flex-col gap-2 rounded-lg border p-2 text-left text-sm transition-colors hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring',
                  theme === x.id && 'border-primary bg-accent/50 ring-2 ring-primary/25',
                )}
              >
                <div className="flex min-h-24 w-full flex-1">
                  <Preview palette={PALETTES[x.id]} />
                </div>
                <span className="flex items-center gap-1.5 px-0.5 font-medium wrap-anywhere">
                  <span>{t(x.label)}</span>
                  {theme === x.id && <Check className="ml-auto size-4 shrink-0 text-primary" />}
                </span>
              </button>
            ))}
          </CardContent>
        </Card>
        <Card data-setting="language" className="@container min-w-0">
          <CardHeader>
            <CardTitle>{t('Language')}</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-3 @sm:grid-cols-2">
            {LOCALES.map(x => (
              <button
                key={x.id}
                type="button"
                lang={x.id}
                disabled={saving}
                onClick={() => void chooseLanguage(x.id)}
                aria-pressed={locale === x.id}
                className={cn(
                  'flex min-h-11 items-center gap-2 rounded-lg border px-4 py-2.5 text-left text-sm transition-colors hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring',
                  locale === x.id && 'border-primary bg-accent/50 ring-2 ring-primary/25',
                )}
              >
                <span className="font-medium">{x.label}</span>
                {locale === x.id && <Check className="ml-auto size-4 text-primary" />}
              </button>
            ))}
          </CardContent>
        </Card>
      </div>
    </>
  )
}
