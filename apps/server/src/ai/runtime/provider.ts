import { createProvider, type Model, type Provider, type Usage } from '@earendil-works/pi-ai'
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy'
import { openAIResponsesApi } from '@earendil-works/pi-ai/api/openai-responses.lazy'
import type { CustomAiProvider, ThinkingLevel } from '@coltex/shared'

/** Only send vendor-specific fields when the administrator selected a format. */
function thinkingOptions(config: CustomAiProvider): Partial<Model<'openai-completions'>> {
  if (config.api === 'openai-responses' || !config.thinkingFormat) return {}
  if (config.thinkingFormat === 'chat-template') {
    const enabled = { $var: 'thinking.enabled' } as const
    return {
      compat: { thinkingFormat: 'chat-template', chatTemplateKwargs: { enable_thinking: enabled, thinking: enabled } },
      // These templates have a switch, not several distinct effort levels.
      thinkingLevelMap: { minimal: null, low: null, high: null },
    }
  }
  const deepseek = config.thinkingFormat === 'deepseek'
  return {
    compat: { thinkingFormat: deepseek ? 'deepseek' : 'openai', supportsReasoningEffort: true },
    thinkingLevelMap: deepseek ? { minimal: null } : { minimal: null, off: 'none' },
  }
}

/** An OpenAI-compatible endpoint configured by the admin. The key is optional (local servers). */
export function customProvider(config: CustomAiProvider): Provider {
  const baseUrl = config.baseUrl.replace(/\/+$/, '')
  return createProvider({
    id: config.id,
    name: config.name,
    baseUrl,
    auth: {
      apiKey: {
        name: `${config.name} API key`,
        login: async interaction => {
          const key = await interaction.prompt({
            type: 'secret',
            message: `API key for ${config.name} (leave empty if the server needs none)`,
          })
          return { type: 'api_key', key: key.trim() || undefined }
        },
        resolve: async ({ credential }) => ({
          auth: { apiKey: credential?.key || 'none' },
          source: credential?.key ? 'stored credential' : 'no key',
        }),
      },
    },
    models: config.models.map(
      (m): Model<'openai-completions' | 'openai-responses'> & { defaultThinking?: ThinkingLevel } => ({
        ...(m.reasoning && thinkingOptions(config)),
        id: m.id,
        name: m.id,
        api: config.api ?? 'openai-completions',
        defaultThinking: m.defaultThinking,
        provider: config.id,
        baseUrl,
        reasoning: m.reasoning,
        input: ['text'],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        // Local servers set their own answer length. Zero omits max_tokens.
        contextWindow: m.contextWindow,
        maxTokens: 0,
      }),
    ),
    api: config.api === 'openai-responses' ? openAIResponsesApi() : openAICompletionsApi(),
  })
}

/** Pi fills missing cache counters with zero. Preserve an explicit zero from the
 * provider without storing any raw response or treating a missing field as a miss. */
export class CacheReporting {
  private reportedZero = false

  observe = (event: unknown) => {
    if (!event || typeof event !== 'object') return
    type RawUsage = {
      prompt_tokens_details?: { cached_tokens?: number }
      input_tokens_details?: { cached_tokens?: number }
      prompt_cache_hit_tokens?: number
      cached_tokens?: number
      cache_read_input_tokens?: number
      cacheReadInputTokens?: number
    }
    const data = event as {
      usage?: RawUsage
      response?: { usage?: RawUsage }
      message?: { usage?: RawUsage }
      metadata?: { usage?: RawUsage }
      usageMetadata?: { cachedContentTokenCount?: number }
    }
    const usage = data.usage ?? data.response?.usage ?? data.message?.usage ?? data.metadata?.usage
    const read = usage?.prompt_tokens_details?.cached_tokens ?? usage?.input_tokens_details?.cached_tokens ??
      usage?.prompt_cache_hit_tokens ?? usage?.cached_tokens ?? usage?.cache_read_input_tokens ??
      usage?.cacheReadInputTokens ?? data.usageMetadata?.cachedContentTokenCount
    if (read !== undefined) this.reportedZero = read === 0
  }

  finish(usage: Usage | undefined) {
    if (this.reportedZero && usage?.cacheRead === 0) Object.assign(usage, { cacheReadReported: true })
    this.reportedZero = false
  }
}
