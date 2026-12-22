import type { EditorState } from '@codemirror/state'
import { buildPattern } from '../search/project-search.ts'

/** Budget for a single preview request. Downloads and compiler diagnostics
 * are independent of this value. */
export const PREVIEW_CHUNK = 2 * 1024 * 1024

/** Search literal text in overlapping windows. Native string matches avoid a
 * per-character walk of a large log or flattening the whole CodeMirror doc. */
export function findBuildText({ doc, selection }: EditorState, query: string, previous: boolean) {
  if (!query) return
  const pattern = buildPattern({ query, caseSensitive: false, wholeWord: false, regex: false })
  const step = Math.max(128 * 1024, query.length)
  function scan(start: number, end: number) {
    for (let scanned = 0; scanned < end - start; scanned += step) {
      const from = previous ? Math.max(start, end - scanned - step) : start + scanned
      const to = Math.min(end, from + step + query.length - 1)
      const text = doc.sliceString(from, to)
      pattern.lastIndex = 0
      let match = pattern.exec(text)
      if (previous && match) {
        let next
        while ((next = pattern.exec(text))) match = next
      }
      if (match) return { anchor: from + match.index, head: from + match.index + match[0].length }
    }
  }
  const { from, to } = selection.main
  // Include matches straddling the cursor when wrapping around.
  return previous
    ? scan(0, from) ?? scan(Math.max(0, from - query.length + 1), doc.length)
    : scan(to, doc.length) ?? scan(0, Math.min(doc.length, to + query.length - 1))
}

/** Use one request for an explicit full read, including behind proxies that
 * ignore Range. Keep the initial and "load more" requests bounded. */
async function* chunks(url: string, offset: number, full: boolean, signal: AbortSignal) {
  const limit = offset + PREVIEW_CHUNK
  const range = `bytes=${offset}-${full ? '' : limit - 1}`
  let response = await fetch(url, { signal, headers: { Range: range } })
  // Empty files have no satisfiable range. Some servers omit Content-Range
  // on 416, so confirm with a normal GET (still subject to the read budget).
  if (response.status === 416 && !offset) {
    await response.body?.cancel()
    response = await fetch(url, { signal })
  }
  if (!response.ok) throw new Error(response.status === 404 ? 'Build file no longer available. Recompile and try again.' : `HTTP ${response.status}`)
  const reader = response.body?.getReader()
  if (!reader) throw new Error('Missing build file')
  try {
    // end is the exclusive end of this response in the uncompressed file.
    let skip = offset
    let size: number | undefined
    let end: number | undefined
    if (response.status === 206) {
      const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('content-range') ?? '')
      if (!match || Number(match[1]) !== offset) throw new Error('Unexpected build file range')
      skip = 0
      end = Number(match[2]) + 1
      size = Number(match[3])
      if (end <= offset || end > size || (!full && end > limit)) throw new Error('Unexpected build file range')
    } else if (!response.headers.has('content-encoding') && response.headers.has('content-length')) {
      end = size = Number(response.headers.get('content-length'))
      if (end < offset) throw new Error('Incomplete build file')
    }

    const buffer = new Uint8Array(Math.min(PREVIEW_CHUNK, (end ?? Infinity) - offset))
    let used = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) {
        const read = offset + used
        if (skip || (end !== undefined && read !== end)) throw new Error('Incomplete build file')
        if (used || size === undefined || !read) yield { bytes: buffer.subarray(0, used), size: size ?? read }
        return
      }
      let pos = Math.min(skip, value.length)
      skip -= pos
      if (end !== undefined && offset + used + value.length - pos > end) throw new Error('Unexpected build file length')
      while (pos < value.length) {
        const count = Math.min(buffer.length - used, value.length - pos)
        buffer.set(value.subarray(pos, pos + count), used)
        used += count
        pos += count
        if (used === buffer.length) {
          yield { bytes: buffer, size }
          offset += used
          used = 0
          if (!full || offset === end) return
        }
      }
    }
  } finally {
    await reader.cancel()
  }
}

/** A reader belongs to one immutable build URL. Decode across byte and
 * CRLF boundaries and keep the original line endings for full-file copy. */
export class BuildText {
  private readonly decoder = new TextDecoder()
  private readonly parts: string[] = []
  private pendingCR = ''
  offset = 0
  size?: number

  get complete() { return this.offset === this.size }
  get text() { return this.parts.join('') }

  async *read(url: string, full: boolean, signal: AbortSignal) {
    while (!this.complete) {
      for await (const { bytes, size } of chunks(url, this.offset, full, signal)) {
        signal.throwIfAborted()
        if (this.size !== undefined && this.size !== size) throw new Error('Build file changed. Recompile and try again.')
        this.size = size
        this.offset += bytes.length
        let part = this.pendingCR + this.decoder.decode(bytes, { stream: !this.complete })
        this.pendingCR = !this.complete && part.endsWith('\r') ? '\r' : ''
        if (this.pendingCR) part = part.slice(0, -1)
        this.parts.push(part)
        yield part
      }
      if (!full) return
    }
  }
}
