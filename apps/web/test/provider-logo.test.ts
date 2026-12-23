import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { modelLogo, providerLogo, themeLogo } from '../src/lib/provider-logo.ts'

const icons = new Set(readdirSync(new URL('../node_modules/@lobehub/icons-static-svg/icons/', import.meta.url))
  .flatMap(file => file.match(/^([a-z0-9]+)(-color)?\.svg$/)?.[1] ?? []))

test('provider icons follow the installed LobeHub set without arbitrary path imports', () => {
  const match = (id: string, hint?: string) => providerLogo(id, hint, icons)
  assert.equal(match('openrouter'), 'openrouter')
  assert.equal(match('qwen-token-plan-individual-cn'), 'qwen')
  assert.equal(match('typesafe'), 'typesafeai')
  assert.equal(match('future-id', 'Perplexity'), 'perplexity')
  assert.equal(match('custom-local', 'Local http://localhost:11434/v1'), 'ollama')
  assert.equal(match('anthropic'), 'claude')
  assert.equal(match('other-router', 'https://example.com/openrouter'), undefined)
  assert.equal(match('logo:../../some-file'), undefined)
  assert.equal(providerLogo('future-brand', undefined, new Set(['futurebrand'])), 'futurebrand')
})

test('flat logos switch ink on low-contrast surfaces and preserve multicolor artwork', () => {
  const logo = (name: string) => readFileSync(new URL(`../node_modules/@lobehub/icons-static-svg/icons/${name}-color.svg`, import.meta.url), 'utf8')
  assert.match(themeLogo(logo('openrouter')), /light-dark\(currentColor, #/i)
  assert.match(themeLogo(logo('qwen')), /light-dark\(#[\da-f]+, currentColor\)/i)
  for (const id of ['claude', 'deepseek']) assert.match(themeLogo(logo(id)), /color-mix/)
  for (const id of ['kimi', 'gemini', 'codex', 'mistral']) assert.equal(themeLogo(logo(id)), logo(id))
})

test('model logos are distinct from the gateway and do not depend on display names', () => {
  const match = (id: string, provider = 'openrouter') => modelLogo(provider, id, icons)
  assert.equal(match('~anthropic/claude-sonnet-latest'), 'claude')
  assert.equal(match('google/gemini-3-flash:free'), 'gemini')
  assert.equal(match('openai/gpt-4.1'), 'openai')
  assert.equal(match('moonshotai/kimi-k3.1-pro'), 'kimi')
  assert.equal(match('meta-llama/llama-4'), 'meta')
  assert.equal(match('x-ai/grok-4'), 'xai')
  assert.equal(match('z-ai/glm-5'), 'zai')
  assert.equal(match('us.anthropic.claude-sonnet-v1:0', 'amazon-bedrock'), 'claude')
  assert.equal(match('us-gov.amazon.nova-lite-v1:0', 'amazon-bedrock'), 'nova')
  assert.equal(match('alibaba/qwen3-14b', 'vercel-ai-gateway'), 'qwen')
  assert.equal(match('@cf/deepseek-ai/deepseek-v4', 'cloudflare-workers-ai'), 'deepseek')
  assert.equal(match('accounts/fireworks/models/gpt-oss-20b', 'fireworks'), 'openai')
  assert.equal(match('claude-sonnet-4', 'github-copilot'), 'claude')
  assert.equal(match('claude-sonnet-4', 'anthropic'), 'claude')
  assert.equal(match('openrouter/auto'), 'openrouter')
  assert.equal(match('auto'), 'openrouter')
  assert.equal(match('deepseek-flash', 'deepseek'), 'deepseek')
  assert.equal(match('deepseek-v4-pro', 'deepseek'), 'deepseek')
  assert.equal(match('thinkingmachines/inkling-2-small'), undefined)
  assert.equal(match('meituan/longcat-2.5', 'vercel-ai-gateway'), 'longcat')
  assert.equal(match('unknown/llamazing'), undefined)
  assert.equal(match('qwenish'), undefined)
})
