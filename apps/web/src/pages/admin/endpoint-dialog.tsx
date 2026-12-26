import { useEffect, useState, type FormEvent } from 'react'
import { Brain, Server } from 'lucide-react'
import { toast } from 'sonner'
import { LocalService, ThinkingFields, type CustomAiProvider, type ThinkingLevel } from '@coltex/shared'
import { ModelIcon, ProviderIcon } from '@/components/provider-icon'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { thinkingLabel } from '@/lib/ai'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

type Format = NonNullable<CustomAiProvider['thinkingFormat']> | 'auto'
type Protocol = NonNullable<CustomAiProvider['api']>
const services: Record<LocalService, { name: string; port: number; format: Format }> = {
  ollama: { name: 'Ollama', port: 11434, format: 'effort' },
  lmstudio: { name: 'LM Studio', port: 1234, format: 'effort' },
  vllm: { name: 'vLLM', port: 8000, format: 'chat-template' },
  llamacpp: { name: 'llama.cpp', port: 8080, format: 'chat-template' },
  mlx: { name: 'mlx-lm', port: 8080, format: 'chat-template' },
  custom: { name: '', port: 8000, format: 'auto' },
}

function serviceOf(endpoint?: CustomAiProvider): LocalService {
  if (endpoint?.localService) return endpoint.localService
  if (!endpoint) return 'custom'
  const hint = (endpoint.name + ' ' + endpoint.baseUrl).toLowerCase()
  return LocalService.options.find(id => services[id].name && hint.includes(services[id].name.toLowerCase()))
    ?? (hint.includes(':11434') ? 'ollama' : hint.includes(':1234') ? 'lmstudio' : 'custom')
}

function parseFields(text: string) {
  try {
    return ThinkingFields.safeParse(JSON.parse(text)).data
  } catch { return undefined }
}

function FieldName({ id, label, required }: { id: string; label: string; required?: boolean }) {
  return (
    <Label htmlFor={id} className="gap-1.5">
      {label}
      {required ? <span className="text-destructive" aria-hidden>*</span>
        : <span className="text-xs font-normal text-muted-foreground">{t('Optional')}</span>}
    </Label>
  )
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'endpoint'

export function EndpointDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  existing: CustomAiProvider[]
  editing?: CustomAiProvider
  hasKey: boolean
  onSave: (p: CustomAiProvider, key?: string | null) => Promise<void>
}) {
  const [name, setName] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [protocol, setProtocol] = useState<Protocol>('openai-completions')
  const [service, setService] = useState<LocalService>('custom')
  const [format, setFormat] = useState<Format>('auto')
  const [json, setJson] = useState('')
  const effective = protocol === 'openai-responses' && format !== 'custom' ? 'auto' : format
  const template = effective === 'chat-template'
  const fields = effective === 'custom' ? parseFields(json) : undefined
  const available: ThinkingLevel[] = template ? ['off', 'medium'] : effective === 'auto'
    ? ['off', 'minimal', 'low', 'medium', 'high'] : ['off', 'low', 'medium', 'high']
  const [modelIds, setModelIds] = useState('')
  const [levels, setLevels] = useState<Map<string, ThinkingLevel | ''>>(new Map())
  const [key, setKey] = useState('')
  const [removeKey, setRemoveKey] = useState(false)
  const [busy, setBusy] = useState(false)
  const editing = props.editing
  const ids = [...new Set(modelIds.split(/[,\s]+/).filter(Boolean))]
  const invalidModels = ids.length > 50 || ids.some(id => id.length > 200)
  const validUrl = URL.canParse(baseUrl) && ['http:', 'https:'].includes(new URL(baseUrl).protocol)
  const differentUrl = !!editing && editing.baseUrl !== baseUrl.trim()

  useEffect(() => {
    setKey('')
    setRemoveKey(false)
    if (!props.open) return
    setName(editing?.name ?? '')
    setBaseUrl(editing?.baseUrl ?? '')
    setService(serviceOf(editing))
    setFormat(editing?.thinkingFormat ?? 'auto')
    setJson(editing?.thinkingFields ? JSON.stringify(editing.thinkingFields, null, 2) : '')
    setProtocol(editing?.api ?? 'openai-completions')
    setModelIds(editing?.models.map(m => m.id).join(', ') ?? '')
    setLevels(new Map(editing?.models.map(m => [m.id, m.defaultThinking ?? (m.reasoning ? 'medium' : '')])))
  }, [props.open, editing])

  function preset(next: LocalService) {
    if (next === service) return
    if (!name.trim() || name === services[service].name) setName(services[next].name)
    setService(next)
    setFormat(services[next].format)
  }

  const choice = (model: string): ThinkingLevel | '' => {
    const level = levels.get(model)
    if (!level || level === 'off') return level ?? ''
    if (template) return 'medium'
    return effective !== 'auto' && level === 'minimal' ? 'low' : level
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || !name.trim() || !validUrl || !ids.length || invalidModels || (effective === 'custom' && !fields)) return
    const prefix = slug(name).slice(0, 35)
    let id = editing?.id ?? `custom-${prefix}`
    for (let n = 2; !editing && props.existing.some(p => p.id === id); n++) id = `custom-${prefix}-${n}`
    const models = ids.map(model => {
      const old = editing?.models.find(m => m.id === model)
      const level = effective === 'custom' ? undefined : choice(model) || undefined
      return {
        contextWindow: 128_000, maxTokens: 16_384, ...old,
        id: model, reasoning: level !== undefined, defaultThinking: level,
      }
    })
    setBusy(true)
    try {
      await props.onSave({
        id, name: name.trim(), baseUrl: baseUrl.trim(), api: protocol, models, localService: service,
        thinkingFormat: effective === 'auto' ? undefined : effective, thinkingFields: fields,
      }, removeKey && !differentUrl ? null : key.trim() || undefined)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="gap-0 p-0 sm:max-w-xl" aria-describedby={undefined}>
        <form onSubmit={submit} className="flex max-h-[92dvh] min-w-0 flex-col">
          <DialogHeader className="border-b px-5 py-4 pr-12">
            <DialogTitle className="flex items-center gap-2">
              <Server className="size-4 shrink-0 text-muted-foreground" />
              <span className="truncate">{editing ? t('Edit') + ' · ' + editing.name : t('Add a self-hosted endpoint')}</span>
            </DialogTitle>
          </DialogHeader>
          <div className="grid min-h-0 grid-cols-1 gap-4 overflow-y-auto p-5">
            <fieldset className="min-w-0">
              <legend className="mb-2 text-sm font-medium">{t('Local service')}</legend>
              <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                {LocalService.options.map(id => (
                  <button type="button" key={id} aria-pressed={service === id} onClick={() => preset(id)}
                    className={cn('flex min-w-0 flex-col items-center justify-center gap-1.5 rounded-lg border px-1 py-2 text-xs font-medium transition-colors',
                      service === id ? 'border-primary bg-primary/5 text-primary' : 'hover:bg-muted')}>
                    <ProviderIcon provider="" localService={id} className="size-5" />
                    <span className="max-w-full truncate">{services[id].name || t('Custom')}</span>
                  </button>
                ))}
              </div>
            </fieldset>
            <div className="grid min-w-0 gap-4 sm:grid-cols-[2fr_3fr]">
              <div className="grid min-w-0 gap-2">
                <FieldName id="ep-name" label={t('Endpoint name')} required />
                <Input id="ep-name" required maxLength={100} placeholder={t('Lab GPU')} value={name} onChange={e => setName(e.target.value)} />
              </div>
              <div className="grid min-w-0 gap-2">
                <FieldName id="ep-url" label={t('Base URL')} required />
                <Input id="ep-url" required type="url" placeholder={'http://host.docker.internal:' + services[service].port + '/v1'}
                  aria-invalid={!!baseUrl && !validUrl} value={baseUrl} onChange={e => setBaseUrl(e.target.value)} />
              </div>
            </div>
            {!!baseUrl && !validUrl && <p role="alert" className="-mt-2 text-xs text-destructive">{t('Enter an HTTP or HTTPS URL.')}</p>}
            <div className="grid min-w-0 items-start gap-4 sm:grid-cols-[3fr_2fr]">
              <div className="grid min-w-0 gap-2">
                <FieldName id="ep-api" label={t('API protocol')} required />
                <Select value={protocol} onValueChange={v => setProtocol(v as Protocol)} required>
                  <SelectTrigger id="ep-api" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent position="popper">
                    <SelectItem value="openai-completions">OpenAI Chat Completions</SelectItem>
                    <SelectItem value="openai-responses">OpenAI Responses</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid min-w-0 gap-2">
                <FieldName id="ep-key" label={props.hasKey ? t('Change API key') : t('API key')} />
                <Input id="ep-key" type="password" autoComplete="new-password" disabled={removeKey && !differentUrl} value={key}
                  placeholder={props.hasKey && !differentUrl ? '••••••••' : 'sk-…'} onChange={e => setKey(e.target.value)} />
                {props.hasKey && (differentUrl ? <p className="text-xs text-muted-foreground">{t('Changing the URL clears the saved key.')}</p> :
                  <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={removeKey} onChange={e => setRemoveKey(e.target.checked)} />{t('Remove')} · {t('API key')}</label>)}
              </div>
            </div>
            <div className="grid min-w-0 gap-2">
              <FieldName id="ep-models" label={t('Models')} required />
              <Input id="ep-models" required placeholder="qwen3:32b, llama3.3" aria-invalid={invalidModels} value={modelIds} onChange={e => setModelIds(e.target.value)} />
              <p className={cn('text-xs text-muted-foreground', invalidModels && 'text-destructive')}>
                {t('Model ids as the server names them, comma-separated.')} {ids.length}/50
              </p>
            </div>
            <section className="grid min-w-0 gap-3 rounded-xl border bg-muted/25 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="ep-format"><Brain className="size-4 text-muted-foreground" />{t('Thinking configuration')}</Label>
                <Select value={effective} onValueChange={v => setFormat(v as Format)}>
                  <SelectTrigger id="ep-format" className="min-w-36 max-w-full bg-card"><SelectValue /></SelectTrigger>
                  <SelectContent position="popper" align="end">
                    <SelectItem value="auto">{t('Automatic')}</SelectItem>
                    {protocol === 'openai-completions' && <>
                      <SelectItem value="effort">reasoning_effort</SelectItem>
                      <SelectItem value="chat-template">chat_template_kwargs</SelectItem>
                      <SelectItem value="deepseek">thinking.type + reasoning_effort</SelectItem>
                    </>}
                    <SelectItem value="custom">{t('Custom')} JSON</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {effective === 'custom' ? (
                <div className="grid min-w-0 gap-2">
                  <FieldName id="ep-fields" label={t('Thinking fields')} required />
                  <Textarea id="ep-fields" required maxLength={4096} className="max-h-40 font-mono md:text-xs" value={json}
                    onChange={e => setJson(e.target.value)} placeholder={'{ "chat_template_kwargs": { "enable_thinking": true } }'} aria-invalid={!!json && !fields} />
                  <p className="text-xs text-muted-foreground">{t('Sent with every model request. Do not include keys or secrets.')}</p>
                  {!!json && !fields && <p role="alert" className="text-xs text-destructive">{t('Enter a JSON object with thinking fields only.')}</p>}
                </div>
              ) : <>
                <p className="text-xs text-muted-foreground">{t('Default leaves thinking to the server.')}</p>
                {!!ids.length && <div className="grid min-w-0 divide-y border-t">
                  {ids.length > 1 && <div className="py-2 text-sm font-medium">{t('Thinking effort')}</div>}
                  {ids.slice(0, 50).map((model, index) => (
                    <div key={model} className="flex min-w-0 items-center gap-2 pt-2 not-last:pb-2">
                      {ids.length === 1 ? (
                        <Label htmlFor="ep-effort-0" className="min-w-0 flex-1">{t('Thinking effort')}</Label>
                      ) : <>
                        <ModelIcon provider="" id={model} localService={service} className="size-4" />
                        <span className="min-w-0 flex-1 truncate font-mono text-xs" title={model}>{model}</span>
                      </>}
                      <Select value={choice(model) || 'default'} onValueChange={v => setLevels(new Map(levels).set(model, v === 'default' ? '' : v as ThinkingLevel))}>
                        <SelectTrigger id={'ep-effort-' + index} className="w-32 shrink-0 bg-card"
                          aria-label={ids.length > 1 ? t('Thinking effort') + ' · ' + model : undefined}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent position="popper" align="end">
                          <SelectItem value="default">{t('Default')}</SelectItem>
                          {available.map(level => <SelectItem key={level} value={level}>{thinkingLabel(level, available)}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                  ))}
                </div>}
              </>}
            </section>
          </div>
          <DialogFooter className="mx-0 mb-0 flex-row items-center justify-end px-5 py-3">
            <span className="mr-auto text-xs text-muted-foreground"><span className="text-destructive">*</span> {t('Required')}</span>
            <Button type="button" variant="outline" onClick={() => props.onOpenChange(false)}>{t('Cancel')}</Button>
            <Button type="submit" disabled={busy || !name.trim() || !validUrl || !ids.length || invalidModels || (effective === 'custom' && !fields)}>
              {editing ? t('Save') : t('Add endpoint')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
