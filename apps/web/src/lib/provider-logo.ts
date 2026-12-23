// Product names that differ from their Pi id. Keep existing brand choices,
// e.g. Gemini for Google and Claude for Anthropic.
const brands = new Map(Object.entries({
  amazonbedrock: 'bedrock',
  antling: 'antgroup',
  anthropic: 'claude',
  cloudflareworkersai: 'workersai',
  google: 'gemini',
  googlevertex: 'vertexai',
  openaicodex: 'codex',
  opencodego: 'opencode',
  xiaomi: 'xiaomimimo',
}))

const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const variants = /(?:[-_. ](?:token[-_. ]plan|ai[-_. ]gateway|individual|team|coding|cn|us|eu|sgp|ams))+$/i

/** Match whole brand names only. A provider id or endpoint never becomes an import path. */
export function providerLogo(provider: string, hint: string | undefined, icons: { has(name: string): boolean }) {
  if (provider.startsWith('logo:')) {
    const name = provider.slice(5)
    return icons.has(name) ? name : undefined
  }
  const id = provider.replace(/^custom-/, '')
  const label = hint?.split(/https?:\/\//i)[0]?.trim()
  for (const raw of [id, label, id.replace(variants, ''), label?.replace(variants, '')]) {
    if (!raw) continue
    const key = normalize(raw)
    const brand = brands.get(key)
    if (brand && icons.has(brand)) return brand
    if (icons.has(key)) return key
    if (key.length >= 4) {
      const alternate = key.endsWith('ai') ? key.slice(0, -2) : key + 'ai'
      if (icons.has(alternate)) return alternate
    }
  }
  // Radius is Pi's gateway. Prefer a dedicated logo if the set gains one.
  if (id === 'radius' && icons.has('pi')) return 'pi'
  const text = `${id} ${hint ?? ''}`.toLowerCase()
  if ((text.includes('ollama') || /:11434\b/.test(text)) && icons.has('ollama')) return 'ollama'
  if (/llama[. -]?cpp/.test(text) && icons.has('llamacpp')) return 'llamacpp'
  if (/mlx[ -]?lm/.test(text) && icons.has('apple')) return 'apple'
  if (text.includes('vllm') && icons.has('vllm')) return 'vllm'
  if ((/lm[ -]?studio|:1234\b/.test(text)) && icons.has('lmstudio')) return 'lmstudio'
  return undefined
}

// Pi exposes gateway, regional Bedrock and bare model ids. Keep this
// display-only lookup independent of the provider used for requests.
const publishers = new Map(Object.entries({
  amazon: 'aws', amazonfmr: 'aws', bytedanceseed: 'bytedance', coherelabs: 'cohere',
  ibmgranite: 'ibm', inclusionai: 'antgroup', metallama: 'meta', metamodels: 'meta',
  spacexai: 'xai', zaiorg: 'zai',
}))
const families = new Map(Object.entries({
  claude: 'claude', gpt: 'openai', chatgpt: 'openai', codex: 'openai', o1: 'openai', o3: 'openai', o4: 'openai',
  gemini: 'gemini', gemma: 'gemma', deepseek: 'deepseek', kimi: 'kimi', qwen: 'qwen', glm: 'zai', zai: 'zai', grok: 'xai',
  llama: 'meta', muse: 'meta', minimax: 'minimax', mimo: 'xiaomimimo', mistral: 'mistral', devstral: 'mistral',
  magistral: 'mistral', ministral: 'mistral', pixtral: 'mistral', voxtral: 'mistral', codestral: 'mistral',
  longcat: 'longcat', step: 'stepfun', amazon: 'aws', nemotron: 'nvidia', mai: 'microsoft', hy: 'hunyuan', nova: 'nova', doubao: 'doubao', ling: 'ling',
}))

// Unqualified ids on these direct services refer to their own models.
const direct = new Set(['openai', 'anthropic', 'google', 'kimi-coding', 'ant-ling', 'deepseek'])

export function modelLogo(provider: string, id: string, icons: { has(name: string): boolean }) {
  const parts = id.trim().toLowerCase().split('/')
  let model = parts.pop()!
  let publisher = parts.at(-1)?.replace(/^~/, '')
  if (provider === 'amazon-bedrock') {
    const segments = model.split('.')
    if (/^(?:global|apac|us-gov|[a-z]{2})$/.test(segments[0]!) && segments.length >= 3) segments.shift()
    if (segments.length >= 2) publisher = segments.shift()
    model = segments.join('.')
  }
  if (provider === 'openrouter' && (id === 'auto' || publisher === 'openrouter')) return providerLogo(provider, undefined, icons)
  const vendor = publisher && publisher !== 'models' && publisher !== 'openrouter'
    ? publishers.get(normalize(publisher)) ?? providerLogo(publisher, undefined, icons) : undefined
  const prefix = model.match(/^(o[134]|[a-z]+)(?=[\d._:-]|$)/)?.[1]
  const family = prefix && families.get(prefix)
  const logo = family && icons.has(family) ? family : vendor
  if (logo && icons.has(logo)) return logo
  if (!publisher && direct.has(provider)) return providerLogo(provider, undefined, icons)
  return undefined
}

/** Keep brand artwork intact. A single fixed ink can use the theme foreground
 * on the surface where it falls below 3:1. The browser resolves light-dark()
 * again on theme changes, including for logos already in the cache. */
export function themeLogo(svg: string) {
  if (/currentColor|url\(|<mask|<image/i.test(svg)) return svg
  const paints = new Set(Array.from(svg.matchAll(/(?:fill|stroke)="([^"]+)"/g), m => m[1]!))
  paints.delete('none')
  const [ink] = paints
  if (paints.size !== 1 || !ink || !/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(ink)) return svg
  const hex = ink.length === 4 ? ink.slice(1).replace(/./g, '$&$&') : ink.slice(1)
  const linear = (index: number) => {
    const c = parseInt(hex.slice(index, index + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  const luminance = 0.2126 * linear(0) + 0.7152 * linear(2) + 0.0722 * linear(4)
  // Include the muted background used for the highlighted provider in the picker.
  const adapt = (contrast: number) => contrast >= 3 ? ink
    : contrast < 2 ? 'currentColor' : `color-mix(in srgb, ${ink} 75%, currentColor)`
  const light = adapt((0.88 + 0.05) / (luminance + 0.05))
  const dark = adapt((luminance + 0.05) / (0.035 + 0.05))
  if (light === dark) return svg
  return svg.replace(/(fill|stroke)="(#[\da-f]+)"/gi, `$1="light-dark(${light}, ${dark})"`)
}
