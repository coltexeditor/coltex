import { useEffect, useState } from 'react'
import type { LocalService } from '@coltex/shared'
import { Bot, SlidersHorizontal } from 'lucide-react'
import { cn } from '@/lib/utils'
import { modelLogo, providerLogo, themeLogo } from '@/lib/provider-logo'

// Discover LobeHub's local icon set at build time. Only the chosen SVG is
// downloaded. Exclude wordmarks and prefer color over monochrome.
const files = import.meta.glob<string>([
  '../../node_modules/@lobehub/icons-static-svg/icons/*.svg',
  '!../../node_modules/@lobehub/icons-static-svg/icons/*-text*.svg',
  '!../../node_modules/@lobehub/icons-static-svg/icons/*-brand*.svg',
], { query: '?raw', import: 'default', exhaustive: true })
const icons = new Map<string, () => Promise<string>>()
for (const [path, load] of Object.entries(files)) {
  const match = path.match(/\/([a-z0-9]+)(-color)?\.svg$/)
  if (match && (match[2] || !icons.has(match[1]!))) icons.set(match[1]!, load)
}
icons.set('llamacpp', () => import('@/assets/llama-cpp.svg?raw').then(m => m.default))
const cache = new Map<string, string>()
const pending = new Map<string, Promise<string>>()

// Hundreds of gateway models can share the same small set of logos.
function loadIcon(logo: string) {
  const loading = pending.get(logo)
  if (loading) return loading
  const request = icons.get(logo)!().then(raw => {
    const svg = themeLogo(raw)
    cache.set(logo, svg)
    return svg
  }).finally(() => pending.delete(logo))
  pending.set(logo, request)
  return request
}

export function ModelIcon({ provider, id, localService, className }: { provider: string; id: string; localService?: LocalService; className?: string }) {
  const logo = modelLogo(provider, id, icons)
  return logo ? <ToolIcon logo={logo} className={className} />
    : <ProviderIcon provider={provider} localService={localService} className={className} />
}

/** An AI tool's logo by its LobeHub name (Settings → AI agent). */
export function ToolIcon({ logo, className }: { logo: string; className?: string }) {
  return <ProviderIcon provider={`logo:${logo}`} className={className} />
}

/** A provider's logo, or a generic bot icon for providers without one. */
export function ProviderIcon({ provider, hint, localService, className }: {
  provider: string; hint?: string; localService?: LocalService; className?: string
}) {
  const logo = localService && localService !== 'custom'
    ? localService === 'mlx' ? 'apple' : localService
    : providerLogo(provider, hint, icons)
  const [loaded, setLoaded] = useState<{ logo: string; source: string }>()
  const svg = logo && (loaded?.logo === logo ? loaded.source : cache.get(logo))

  useEffect(() => {
    if (!logo || svg) return
    let live = true
    void loadIcon(logo).then(source => {
      if (live) setLoaded({ logo, source })
    }).catch(() => { if (live) setLoaded(undefined) })
    return () => { live = false }
  }, [logo, svg])

  if (localService === 'custom') return <SlidersHorizontal className={cn('size-5 text-muted-foreground', className)} />
  if (!svg) return <Bot className={cn('size-5 text-muted-foreground', className)} />
  return (
    <span
      className={cn('inline-flex size-5 shrink-0 text-foreground [&>svg]:size-full',
        logo === 'openrouter' ? '[&>svg]:text-black dark:[&>svg]:text-foreground' : '[&>svg]:text-foreground', className)}
      aria-hidden
      // Trusted, bundled SVG files (not user content).
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  )
}
