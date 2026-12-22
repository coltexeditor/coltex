import { useEffect, useState } from 'react'
import { Copy, Download } from 'lucide-react'
import { toast } from 'sonner'
import { TEXT_OUTPUT, type CompileResult } from '@coltex/shared'
import { api } from '../lib/api.ts'
import { copyText } from '../lib/clipboard.ts'
import { formatBytes } from '../lib/format.ts'
import { t } from '../lib/i18n.ts'
import { Button } from './ui/button.tsx'
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from './ui/dialog.tsx'

const MAX_PREVIEW = 2 * 1024 * 1024

export function BuildFiles({ result, projectId }: { result: CompileResult; projectId: string }) {
  const files = Object.values(TEXT_OUTPUT).filter(name => result.outputFiles.includes(name))
  const [selected, setSelected] = useState<string>()
  const name = files.find(file => file === selected) ?? files[0]
  if (!name) return null
  const url = api.buildUrl(projectId, result.buildId, name)

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">{t('Build files')}</Button>
      </DialogTrigger>
      <DialogContent className="flex h-[min(640px,85dvh)] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl" aria-describedby={undefined}>
        <DialogTitle className="border-b px-4 py-3 pr-12">{t('Build files')}</DialogTitle>
        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          <div className="flex shrink-0 gap-1 overflow-auto border-b bg-muted/40 p-2 sm:w-44 sm:flex-col sm:border-r sm:border-b-0">
            {files.map(file => (
              <Button key={file} size="sm" variant={file === name ? 'secondary' : 'ghost'} aria-pressed={file === name}
                className="justify-start font-mono text-xs" onClick={() => setSelected(file)}>
                {file}
              </Button>
            ))}
          </div>
          {/* Never leave the previous file's contents on screen during a fetch or auto-compile. */}
          <Preview key={url} name={name} url={url} />
        </div>
      </DialogContent>
    </Dialog>
  )
}

function Preview({ name, url }: { name: string; url: string }) {
  const [file, setFile] = useState<{ size: number; text?: string }>()
  const [error, setError] = useState<string>()
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      const response = await fetch(url, { signal })
      if (!response.ok) throw new Error(response.status === 404 ? 'Build file no longer available. Recompile and try again.' : `HTTP ${response.status}`)
      const size = Number(response.headers.get('content-length'))
      if (size > MAX_PREVIEW) {
        await response.body?.cancel()
        if (!signal.aborted) setFile({ size })
        return
      }
      const data = await response.blob()
      const text = data.size <= MAX_PREVIEW ? await data.text() : undefined
      if (!signal.aborted) setFile({ size: data.size, text })
    }
    void load().catch(e => { if (!signal.aborted) setError(e.message) })
    return () => controller.abort()
  }, [url])

  async function copy() {
    if (file?.text === undefined) return
    if (await copyText(file.text)) toast.success(t('Copied'))
    else toast.error('Could not copy the file')
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
        <span className="mr-auto truncate font-mono text-xs">{name}</span>
        {file && <span className="text-xs text-muted-foreground">{formatBytes(file.size)}</span>}
        <div className="flex gap-1">
          <Button variant="ghost" size="sm" disabled={!file?.text} onClick={copy}><Copy /> {t('Copy')}</Button>
          <Button variant="outline" size="sm" asChild><a href={url} download={name}><Download /> {t('Download')}</a></Button>
        </div>
      </div>
      {file?.text !== undefined ? (
        <pre tabIndex={0} className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap p-4 font-mono text-xs wrap-anywhere">{file.text}</pre>
      ) : (
        <div role="status" className="m-auto p-4 text-muted-foreground">
          {error ?? (file ? t('This file is too large to preview.') : t('Loading…'))}
        </div>
      )}
    </div>
  )
}
