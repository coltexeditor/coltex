import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { PING_MS, isPdfPopup, listenForPdfMessages, openPdfWindow, sendPdfMessage, type EditorMessage, type PdfWindowMessage } from './pdf-window.ts'

type State = Extract<EditorMessage, { type: 'state' }>
type Actions = {
  compile: () => Promise<unknown>
  syncToPdf: () => Promise<void>
  syncToCode: (pos: { page: number; h: number; v: number }) => Promise<void>
  open: (file: string, line: number) => Promise<void>
}

export function usePdfWindow(projectId: string, state: State, actions: Actions, setError: (message: string) => void) {
  const [pdfDetached, setPdfDetached] = useState(false)
  const pdfDetachedRef = useRef(false)
  pdfDetachedRef.current = pdfDetached
  const popup = useRef<Window | null>(null)
  const detachPdf = () => {
    if (popup.current && isPdfPopup(popup.current, projectId)) popup.current.focus()
    else {
      popup.current = openPdfWindow(projectId)
      if (!popup.current) setError('Could not open the PDF window. Allow pop-ups for this site and try again.')
    }
  }
  const pdfWindowSend = (message: EditorMessage) => sendPdfMessage(popup.current, projectId, message)
  const pdfAi = useRef<(message: PdfWindowMessage) => void>(undefined)
  const currentState = useEffectEvent(() => state)
  const handleAction = useEffectEvent((m: PdfWindowMessage) => {
    if (m.type === 'compile') void actions.compile()
    else if (m.type === 'sync-to-pdf') void actions.syncToPdf()
    else if (m.type === 'sync-to-code') void actions.syncToCode(m.pos)
    else if (m.type === 'open') void actions.open(m.file, m.line).catch(e => setError(e.message))
    else if (m.type === 'ask-selection' || m.type === 'ask-log') pdfAi.current?.(m)
  })
  const release = () => {
    popup.current = null
    setPdfDetached(false)
  }
  const attachPdf = () => {
    pdfWindowSend({ type: 'close' })
    release()
  }
  useEffect(() => {
    const stop = listenForPdfMessages<PdfWindowMessage>(projectId, (source, m) => {
      if (m.type === 'bye') {
        if (source === popup.current) release()
        return
      }
      if (!isPdfPopup(source, projectId)) return
      if (m.type === 'hello' || m.type === 'ping') {
        if (popup.current && popup.current !== source && isPdfPopup(popup.current, projectId)) return
        const reconnect = !popup.current
        popup.current = source
        setPdfDetached(true)
        pdfWindowSend(m.type === 'hello' || reconnect ? currentState() : { type: 'pong' })
        return
      }
      if (source !== popup.current) return
      handleAction(m)
    })
    const closing = () => pdfWindowSend({ type: 'closing' })
    window.addEventListener('pagehide', closing)
    return () => {
      closing()
      window.removeEventListener('pagehide', closing)
      stop()
    }
  }, [projectId])
  useEffect(() => {
    if (!pdfDetached) return
    // Background windows can have their timers throttled. Check the actual window.
    const timer = window.setInterval(() => {
      if (popup.current && !isPdfPopup(popup.current, projectId)) release()
    }, PING_MS)
    return () => window.clearInterval(timer)
  }, [projectId, pdfDetached])
  useEffect(() => {
    if (pdfDetached) pdfWindowSend(state)
  }, [pdfDetached, state])

  return { pdfDetached, pdfDetachedRef, detachPdf, attachPdf, pdfWindowSend, pdfAi }
}
