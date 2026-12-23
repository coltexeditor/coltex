import type { AiProviderCheck } from '@coltex/shared'

type Probe = { url: string; via: 'models' | 'key'; auth: 'bearer' | 'anthropic' | 'google'; shape?: 'balance' | 'usage' }

/** Use only the provider's own API or a custom endpoint saved by the admin.
 * A working model list does not imply that a credential can run inference. */
export function providerProbe(
  id: string, type: string, custom: string | undefined, models: readonly { api: string; baseUrl: string }[],
): Probe | undefined {
  if (id === 'openrouter') return { url: 'https://openrouter.ai/api/v1/key', via: 'key', auth: 'bearer' }
  // Account tokens are scoped to a particular login flow, not generic API keys.
  if (type !== 'api_key') return
  if (id === 'anthropic') return { url: 'https://api.anthropic.com/v1/models', via: 'models', auth: 'anthropic' }
  if (id === 'google') return { url: 'https://generativelanguage.googleapis.com/v1beta/models', via: 'models', auth: 'google' }
  if (id === 'mistral') return { url: 'https://api.mistral.ai/v1/models', via: 'models', auth: 'bearer' }
  if (id === 'deepseek') return { url: 'https://api.deepseek.com/models', via: 'models', auth: 'bearer' }
  const base = custom ?? models.find(m =>
    (m.api === 'openai-completions' || m.api === 'openai-responses') && /\/v1\/?$/.test(m.baseUrl),
  )?.baseUrl
  if (!base || /[{}]/.test(base)) return
  const url = URL.parse(base)
  if (!url || (url.protocol !== 'https:' && !(custom && url.protocol === 'http:')) ||
    url.username || url.password || url.search || url.hash) return
  url.pathname = url.pathname.replace(/\/+$/, '') + '/models'
  return { url: url.href, via: 'models', auth: 'bearer' }
}

/** Discard the response after checking its shape. Never return credentials,
 * billing details, provider error bodies or internal endpoint URLs. */
export async function runProbe(probe: Probe, key?: string, request: (url: string, options: RequestInit) => Promise<Response> = fetch): Promise<AiProviderCheck> {
  const headers: Record<string, string> = { accept: 'application/json' }
  if (key) {
    if (probe.auth === 'anthropic') {
      headers['x-api-key'] = key
      headers['anthropic-version'] = '2023-06-01'
    } else if (probe.auth === 'google') headers['x-goog-api-key'] = key
    else headers.authorization = `Bearer ${key}`
  }
  const signal = AbortSignal.timeout(10_000)
  const start = performance.now()
  try {
    const response = await request(probe.url, { method: 'GET', headers, redirect: 'manual', signal })
    const ms = Math.round(performance.now() - start)
    if (!response.ok) {
      await response.body?.cancel()
      if (response.status === 401 || response.status === 403) return { status: 'denied' }
      if ([404, 405, 501].includes(response.status)) return { status: 'unsupported' }
      return { status: 'failed', http: response.status }
    }
    if (!response.body) return { status: 'unsupported' }
    const chunks: Uint8Array[] = []
    let bytes = 0
    for await (const chunk of response.body) {
      bytes += chunk.length
      if (bytes > 5 * 1024 * 1024) return { status: 'unsupported' }
      chunks.push(chunk)
    }
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    const valid = probe.shape === 'balance' ? typeof body?.is_available === 'boolean' && Array.isArray(body.balance_infos)
      : probe.shape === 'usage' ? typeof body?.key?.usage === 'number'
      : probe.via === 'key'
      ? typeof body?.data?.label === 'string' || typeof body?.data?.usage === 'number'
      : Array.isArray(probe.auth === 'google' ? body?.models : body?.data)
    return valid && !body.error ? { status: 'reachable', via: probe.via, ms } : { status: 'unsupported' }
  } catch (error) {
    if (signal.aborted) return { status: 'timeout' }
    return { status: error instanceof SyntaxError ? 'unsupported' : 'failed' }
  }
}
