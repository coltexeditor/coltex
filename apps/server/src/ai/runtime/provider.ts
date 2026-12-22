import { createProvider, type Model, type Provider } from '@earendil-works/pi-ai'
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy'
import type { CustomAiProvider } from '@coltex/shared'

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
      (m): Model<'openai-completions'> => ({
        id: m.id,
        name: m.id,
        api: 'openai-completions',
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
    api: openAICompletionsApi(),
  })
}
