import type { AiPdfSelection, CompileResult, PdfPosition } from '@coltex/shared'

/** Editor → PDF window. */
export type EditorMessage =
  | { type: 'state'; name: string; diagnosticSources: Set<string>; result?: CompileResult; pdfBuild?: CompileResult; compiling: boolean; stale: boolean; target?: string; error?: string; ai: boolean; canFix: boolean }
  | { type: 'positions'; positions: PdfPosition[] }
  | { type: 'pong' }
  /** The editor window is going away. */
  | { type: 'closing' }
  /** The editor shows the PDF itself again: close this window. */
  | { type: 'close' }

/** PDF window → editor. */
export type PdfWindowMessage =
  | { type: 'hello' }
  | { type: 'ping' }
  | { type: 'bye' }
  | { type: 'compile' }
  | { type: 'ask-selection'; selection: AiPdfSelection }
  | { type: 'ask-log'; buildId: string; index?: number }
  | { type: 'sync-to-pdf' }
  | { type: 'sync-to-code'; pos: { page: number; h: number; v: number } }
  | { type: 'open'; file: string; line: number }

export const PING_MS = 2000
export const pdfWindowRoute = (projectId: string) => `/project/${projectId}/pdf`

// Two tabs editing the same project can each have their own PDF. Address the
// other window directly, including when the editor has reloaded in place.
export function sendPdfMessage(target: Window | null, projectId: string, message: EditorMessage | PdfWindowMessage) {
  if (target && !target.closed) target.postMessage({ channel: 'coltex:pdf', projectId, message }, window.location.origin)
}

export function listenForPdfMessages<T extends EditorMessage | PdfWindowMessage>(
  projectId: string, receive: (source: Window, message: T) => void,
) {
  const listener = (event: MessageEvent) => {
    const { data, source } = event
    if (event.origin !== window.location.origin || data?.channel !== 'coltex:pdf' || data.projectId !== projectId) return
    if (!source || !('opener' in source) || !data.message?.type) return
    receive(source, data.message)
  }
  window.addEventListener('message', listener)
  return () => window.removeEventListener('message', listener)
}

export function isPdfPopup(popup: Window, projectId: string) {
  try {
    return !popup.closed && popup.opener === window && popup.location.hash === `#${pdfWindowRoute(projectId)}`
  } catch {
    // The popup has navigated away to another origin.
    return false
  }
}

export function openPdfWindow(projectId: string) {
  const url = `${window.location.pathname}#${pdfWindowRoute(projectId)}`
  // A project-wide window name would reuse another editor's popup and opener.
  const win = window.open(url, '_blank', 'popup,width=900,height=1000')
  win?.focus()
  return win
}
