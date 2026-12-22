import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AiMessageBody } from '@coltex/shared'
import { userMessage } from '../src/ai/prompt.ts'

test('PDF selections are quoted with their page range, not a source file or instructions', () => {
  const quote = { fromPage: 3, toPage: 5, text: 'A paragraph\nwith "quotes"' }
  const body = AiMessageBody.parse({ text: 'Explain', pdfSelection: quote })
  const prompt = userMessage(body, [])
  assert.deepEqual(prompt.attachments, ['PDF · 3–5'])
  assert.match(prompt.text, /rendered PDF/)
  assert.ok(prompt.text.includes(JSON.stringify(quote.text)))
  for (const patch of [{ fromPage: 0 }, { toPage: 1 }, { text: ' ' }, { text: 'x'.repeat(50_001) }]) {
    assert.equal(AiMessageBody.safeParse({ ...body, pdfSelection: { ...quote, ...patch } }).success, false)
  }
})
