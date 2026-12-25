import { useRef, useState, type ReactNode } from 'react'
import { COMPACT_QUERY, NARROW_QUERY, useMediaQuery } from '../lib/use-media-query.ts'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from './ui/resizable.tsx'

type Tool = 'files' | 'references' | 'search' | 'ai' | 'review' | 'chat'

export const PANE_MIN_WIDTH = 280
export const SPLIT_MIN_WIDTH = PANE_MIN_WIDTH * 2 + 1 // Include the separator.

export function useEditorPanels() {
  const compact = useMediaQuery(COMPACT_QUERY)
  const [navigation, openPanel] = useState<Tool | null>(() => window.matchMedia(COMPACT_QUERY).matches ? null : 'files')
  return { compact, navigation, openPanel, closeNavigation: () => openPanel(null) }
}

type WorkspaceProps = {
  tool: Tool | null
  panel: ReactNode
  compact: boolean
  agentOnly: boolean
  children: ReactNode
}

/** Keep one mounted sidebar across tool changes. Remember its dragged width
 * for reopening it without affecting the nested editor/PDF split. */
export function EditorWorkspace({ tool, panel, compact, agentOnly, children }: WorkspaceProps) {
  const container = useRef<HTMLDivElement>(null)
  const width = useRef<number>(undefined)
  const single = useMediaQuery(NARROW_QUERY)
  const laptop = useMediaQuery('(max-width: 1249px)')
  const max = single ? '70%' : laptop ? '55%' : '65%'
  const overlay = compact || agentOnly
  const sidebar = tool && panel && (
    <aside data-tool={tool} className={`flex h-full min-w-0 flex-col bg-card ${overlay ? 'absolute inset-0 z-20' : ''}`}>
      {panel}
    </aside>
  )
  return (
    <div ref={container} className="relative flex min-w-0 flex-1">
      <ResizablePanelGroup orientation="horizontal" className={agentOnly ? 'invisible' : undefined} inert={agentOnly} onLayoutChanged={(layout, { isUserInteraction }) => {
        if (isUserInteraction && layout.sidebar && container.current) {
          width.current = (container.current.clientWidth - 1) * layout.sidebar / 100
        }
      }}>
        {!overlay && sidebar && (
          <ResizablePanel id="sidebar" groupResizeBehavior="preserve-pixel-size"
            defaultSize={width.current ?? (laptop ? 312 : 352)}
            minSize={232} maxSize={max}>
            {sidebar}
          </ResizablePanel>
        )}
        {!overlay && sidebar && <ResizableHandle withHandle />}
        <ResizablePanel id="workspace" minSize={single ? 0 : SPLIT_MIN_WIDTH}>
          {children}
        </ResizablePanel>
      </ResizablePanelGroup>
      {overlay && sidebar}
    </div>
  )
}
