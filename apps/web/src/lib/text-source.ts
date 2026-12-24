import type { Text } from '@codemirror/state'

/** A source's current text: either a string or CodeMirror's immutable document tree. */
export type TextSource = string | Text

const materialized = new WeakMap<Text, string>()

/** Convert lazily and reuse the string for the same CodeMirror document snapshot. */
export function textSourceString(source: TextSource): string {
  if (typeof source === 'string') return source
  let text = materialized.get(source)
  if (text === undefined) {
    text = source.toString()
    materialized.set(source, text)
  }
  return text
}

/** A compact content fingerprint for noticing remote edits while a file was closed. */
export function textDigest(source: TextSource): string {
  const text = textSourceString(source)
  let h1 = 2166136261 >>> 0
  let h2 = 5381 >>> 0
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0
    h2 = Math.imul(h2 ^ c, 33) >>> 0
  }
  return `${text.length}:${h1.toString(36)}:${h2.toString(36)}`
}
