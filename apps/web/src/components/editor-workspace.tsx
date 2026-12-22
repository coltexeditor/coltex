import { useRef, useState, type ReactNode } from 'react'
import { COMPACT_QUERY, NARROW_QUERY, useMediaQuery } from '../lib/use-media-query.ts'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from './ui/resizable.tsx'

type Tool = 'files' | 'references' | 'search' | 'ai' | 'review' | 'chat'

export function useEditorPanels() {
  const compact = useMediaQuery(COMPACT_QUERY)
  const [navigation, openPanel] = useState<Tool | null>(() => window.matchMedia(COMPACT_QUERY).matches ? null : 'files')
  return { compact, navigation, openPanel, closeNavigation: () => openPanel(null) }
}

type WorkspaceProps = {
  tool: Tool | null
  panel: ReactNode
  compact: boolean
  expanded: boolean
  children: ReactNode
}

/** Files, Review and Chat share a width so switching among them never moves
 * the PDF. The editor/PDF split stays mounted even with the sidebar closed. */
export function EditorWorkspace({ tool, panel, compact, expanded, children }: WorkspaceProps) {
  const container = useRef<HTMLDivElement>(null)
  const widths = useRef(new Map<Tool, number>())
  const single = useMediaQuery(NARROW_QUERY)
  const laptop = useMediaQuery('(max-width: 1249px)')
  const id = tool === 'review' || tool === 'chat' ? 'files' : tool
  const initial = id === 'ai' ? 380 : id === 'files' ? (laptop ? 248 : 288) : 312
  const max = single ? '52%' : laptop ? '35%' : '48%'
  const sidebar = tool && panel && (
    <aside data-tool={tool} className={`flex h-full min-w-0 flex-col bg-card ${compact ? 'absolute inset-0 z-20' : ''}`}>{panel}</aside>
  )
  return (
    <div ref={container} className="relative flex min-w-0 flex-1">
      <ResizablePanelGroup orientation="horizontal" onLayoutChanged={(layout, { isUserInteraction }) => {
        if (isUserInteraction && !expanded && id && layout[id] && container.current) {
          widths.current.set(id, (container.current.clientWidth - 1) * layout[id]! / 100)
        }
      }}>
        {!compact && id && sidebar && (
          <ResizablePanel id={id} key={id} groupResizeBehavior="preserve-pixel-size"
            defaultSize={expanded ? max : widths.current.get(id) ?? initial}
            minSize={expanded ? max : 232} maxSize={max}>
            {sidebar}
          </ResizablePanel>
        )}
        {!compact && sidebar && <ResizableHandle withHandle />}
        <ResizablePanel id="workspace" minSize={single ? 0 : 561}>
          {children}
        </ResizablePanel>
      </ResizablePanelGroup>
      {compact && sidebar}
    </div>
  )
}
