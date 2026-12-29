import { Paperclip, RotateCcw, Send, Square, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { buildTranslationPrompt, buildTranslationSystem, createChat, formatLlmError, releaseChatEngine, type Chat } from '../engines/llm'
import { LLMS } from '../engines/models'
import { subscribe, telemetry } from '../engines/runtime'
import type { ChatExample } from '../tools/catalog'
import { Button, Card, CopyButton, fileLabelFocus, formatProgressText, inputClass, ProgressBar, useDownloadProgress } from './common'
import { FormattedText } from './FormattedText'

const LANGUAGES = ['español', 'inglés', 'portugués', 'francés', 'alemán', 'italiano', 'chino', 'japonés']
const MAX_ATTACH_CHARS = 8000
type Phase = 'idle' | 'loading' | 'generating' | 'stopping'

interface ChatMessage {
  role: 'user' | 'assistant'
  text: string
  stopped?: boolean
}

export function ChatWorkspace({ system, starters, translator, draftReference }: {
  system: string
  starters: ChatExample[]
  translator?: boolean
  draftReference?: ReactNode
}) {
  const [modelId, setModelId] = useState(LLMS[0].id)
  const [custom, setCustom] = useState<File | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [draft, setDraft] = useState('')
  const [target, setTarget] = useState('inglés')
  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState('')
  const [lastFailed, setLastFailed] = useState<string | null>(null)
  const [attachmentNote, setAttachmentNote] = useState('')
  const chat = useRef<Chat | null>(null)
  const pending = useRef<AbortController | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const conversation = useRef<HTMLDivElement>(null)
  const hasReference = !!draftReference
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const model = LLMS.find((m) => m.id === modelId)!
  const progress = useDownloadProgress()
  const webGpu = useSyncExternalStore(subscribe, () => telemetry.webGpu)
  const gpuReady = webGpu === 'available'
  const busy = phase !== 'idle'

  function reset() {
    const active = chat.current
    chat.current = null
    return active?.close() ?? Promise.resolve()
  }

  function switchModel(nextModelId: string | null, nextCustom: File | null = null) {
    void reset().then(() => releaseChatEngine())
    setCustom(nextCustom)
    if (nextModelId !== null) setModelId(nextModelId)
    setError('')
    setLastFailed(null)
  }

  useEffect(() => () => {
    pending.current?.abort()
    reset()
  }, [])
  useEffect(() => {
    if (hasReference) conversation.current?.scrollIntoView({ block: 'start' })
  }, [hasReference, messages.length])
  useEffect(() => {
    const scroller = end.current?.parentElement
    if (!messages.length) scroller?.scrollTo({ top: 0 })
    else if (hasReference && scroller) scroller.scrollTop = scroller.scrollHeight
    else end.current?.scrollIntoView({ block: 'nearest' })
  }, [hasReference, messages])

  async function send(text: string, isRetry = false) {
    const clean = text.trim()
    if (!clean || pending.current || !gpuReady) return
    const request = new AbortController()
    pending.current = request
    setError('')
    setLastFailed(null)
    setAttachmentNote('')
    if (!isRetry || draft.trim() === clean) setDraft('')
    setMessages((m) => (isRetry ? [...m, { role: 'assistant', text: '' }] : [...m, { role: 'user', text: clean }, { role: 'assistant', text: '' }]))
    let latest = ''
    const answer = (value: string) => {
      latest = value
      if (!request.signal.aborted) setMessages((m) => [...m.slice(0, -1), { role: 'assistant', text: value }])
    }
    try {
      // Each translation is independent, so earlier ones must not leak into it.
      if (translator) await reset()
      let current = chat.current
      if (!current) {
        setPhase('loading')
        const effectiveSystem = translator ? buildTranslationSystem(system, target) : system
        current = await createChat(custom ?? model, effectiveSystem, { translator })
        if (request.signal.aborted) {
          await current.close()
          return
        }
        chat.current = current
      }
      setPhase('generating')
      try {
        await current.send(translator ? buildTranslationPrompt(clean, target) : clean, answer)
      } catch (e) {
        if (!current.spent) throw e
      }
      if (request.signal.aborted) return
      if (!latest.trim()) {
        setMessages((m) => [
          ...m.slice(0, -1),
          { role: 'assistant', text: current.spent ? 'Generación detenida.' : 'El modelo no generó respuesta. Intenta reformular la consulta.', stopped: true },
        ])
      }
      if (current.spent && chat.current === current) await reset()
    } catch (e) {
      if (request.signal.aborted) return
      await reset()
      const errText = e instanceof Error ? e.message : String(e)
      if (/device was lost|webgpu|out of memory|oom|token id|out of range|vocab size|sampler/i.test(errText)) {
        await releaseChatEngine()
      }
      setMessages((m) => m.slice(0, -1))
      setDraft((currentDraft) => (currentDraft.trim() ? currentDraft : clean))
      setError(formatLlmError(e, custom?.name ?? model.label))
      setLastFailed(clean)
    } finally {
      pending.current = null
      if (!request.signal.aborted) setPhase('idle')
    }
  }

  function stop() {
    if (phase !== 'generating' || !chat.current) return
    chat.current.stop()
    setPhase('stopping')
  }

  function clearAll() {
    reset()
    setMessages([])
    setError('')
    setLastFailed(null)
    setAttachmentNote('')
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_260px] xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="order-2 space-y-3 lg:order-none lg:col-start-2 lg:row-start-1">
        <Card title="Modelo local">
          <div className="space-y-3">
            <select
              className={`${inputClass} w-full`}
              aria-label="Modelo local"
              value={modelId}
              disabled={busy}
              onChange={(e) => switchModel(e.target.value, null)}
            >
              {LLMS.map((m) => <option key={m.id} value={m.id}>{m.label} · {m.mb} MB</option>)}
            </select>
            <p className="text-xs text-muted">
              {custom ? (
                <>
                  Usando {custom.name}{' '}
                  <button
                    type="button"
                    disabled={busy}
                    className="cursor-pointer text-signal-ink underline-offset-4 hover:underline disabled:opacity-40"
                    onClick={() => switchModel(null, null)}
                  >
                    (volver al catálogo)
                  </button>
                </>
              ) : model.note}
            </p>
            <label className={`${fileLabelFocus} block cursor-pointer rounded text-xs text-signal-ink underline-offset-4 hover:underline`}>
              …o usar un archivo .litertlm propio
              <input
                type="file"
                accept=".litertlm,.task"
                className="sr-only"
                aria-label="Usar un archivo de modelo propio"
                disabled={busy}
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null
                  if (file) switchModel(null, file)
                  e.target.value = ''
                }}
              />
            </label>
            <Button onClick={clearAll} disabled={busy}>
              <Trash2 size={14} /> Nueva conversación
            </Button>
            {!custom && (
              <div className={`space-y-2 border-l-2 bg-panel p-3 text-xs ${
                modelId === 'gemma4'
                  ? 'border-line text-muted'
                  : 'border-signal text-ink'
              }`}>
                <p>
                  {modelId === 'gemma4'
                    ? 'Gemma 4 E2B (~2 GB): mejor precisión en traducción y reglas estrictas. Solo se descarga al enviar tu primer mensaje.'
                    : modelId === 'smollm'
                      ? 'SmolLM2 135M es solo para pruebas básicas: suele fallar en español, traducciones y formatos estrictos.'
                      : translator
                        ? 'Qwen3 0.6B (614 MB) es ligero, pero puede mezclar idiomas (sobre todo al portugués) o añadir detalles. Para traducciones más fieles, puedes elegir Gemma 4 E2B (~2 GB, solo se descarga al traducir).'
                        : 'Qwen3 0.6B (614 MB) es rápido para consultas simples, pero puede omitir reglas estrictas (tablas, conteos o cláusulas). Para tareas exigentes, puedes elegir Gemma 4 E2B (~2 GB, solo se descarga al enviar).'}
                </p>
                {modelId !== 'gemma4' && (
                  <button
                    type="button"
                    disabled={busy}
                    className="cursor-pointer font-semibold text-signal-ink hover:underline disabled:opacity-40"
                    onClick={() => switchModel('gemma4', null)}
                  >
                    Seleccionar Gemma 4 E2B (descarga ~2 GB al usar)
                  </button>
                )}
              </div>
            )}
            <p className="text-xs text-muted">Todas las respuestas vienen del modelo local sin plantillas ni resultados simulados. Verifica cifras, normas y textos legales.</p>
          </div>
        </Card>
      </div>
      <div ref={conversation} className={`flex ${hasReference ? 'h-[min(100dvh-9rem,48rem)] min-h-[26rem] scroll-mt-30 lg:scroll-mt-20 short:h-[calc(100dvh-1rem)] short:min-h-64 short:scroll-mt-2' : 'h-[min(calc(100dvh-19rem),48rem)] min-h-[22rem] short:h-[calc(100dvh-9rem)] short:min-h-56'} min-w-0 flex-col border border-ink bg-panel lg:col-start-1 lg:row-start-1`}>
        {draftReference}
        {translator && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5 text-sm">
            <span className="text-muted">Cada traducción se ejecuta de forma independiente.</span>
            <label className="flex items-center gap-2 text-muted">
              <span>Traducir al</span>
              <select className={inputClass} value={target} disabled={busy} onChange={(e) => setTarget(e.target.value)}>
                {LANGUAGES.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </label>
          </div>
        )}
        <div className="min-h-0 flex-1 space-y-4 overflow-auto p-4 sm:p-6">
          {!gpuReady && (
            <p role="status" className="border-l-2 border-signal bg-paper p-3 text-sm">
              {webGpu === 'checking' ? 'Comprobando WebGPU…'
                : webGpu === 'not-supported' ? 'El navegador no admite WebGPU. El chat local necesita un navegador compatible.'
                : 'Sin adaptador WebGPU activo: el chat local requiere Chrome o Edge con aceleración por hardware. Las herramientas de visión y audio sí funcionan en CPU.'}
            </p>
          )}
          {messages.length === 0 && (
            <div className="max-w-2xl">
              <p className="text-2xl font-medium tracking-tight">{translator ? 'Escribe o pega un texto para traducirlo.' : 'Escribe tu pregunta o empieza con un ejemplo.'}</p>
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                {starters.map((example) => (
                  <button
                    key={example.label}
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (translator && example.target) setTarget(example.target)
                      setDraft(example.prompt)
                      setAttachmentNote('')
                      textareaRef.current?.focus()
                    }}
                    className="cursor-pointer rounded-sm border border-line bg-paper p-3 text-left transition-colors hover:border-ink disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <span className="block text-sm font-semibold">{example.label}</span>
                    <span className="mt-0.5 block text-xs text-muted">{example.description}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m, i) => {
            const isPending = busy && i === messages.length - 1 && m.role === 'assistant' && !m.text
            const canCopy = m.role === 'assistant' && !m.stopped && !!m.text && (!busy || i < messages.length - 1)
            const percent = progress?.total ? Math.min(100, (progress.loaded / progress.total) * 100) : 0
            return (
              <div
                key={i}
                className={`break-words ${
                  m.role === 'user'
                    ? 'ml-auto max-w-[85%] whitespace-pre-wrap bg-ink px-4 py-2.5 text-sm text-panel'
                    : m.stopped
                      ? 'whitespace-pre-wrap border-l-2 border-line pl-4 text-sm italic text-muted'
                      : 'max-w-[68ch] border-l-2 border-signal pl-4 text-base leading-relaxed'
                }`}
              >
                {draftReference && m.role === 'assistant' && !m.stopped && (
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide">Borrador del modelo</p>
                )}
                {m.text ? (
                  m.role === 'assistant' && !m.stopped ? <FormattedText text={m.text} /> : m.text
                ) : (isPending ? (
                  <div className="space-y-1.5">
                    <span role="status" className="text-muted">
                      {phase === 'loading' ? `${progress ? formatProgressText(progress) : 'Cargando el modelo…'} La carga no se puede cancelar desde el chat.`
                        : phase === 'stopping' ? 'Deteniendo la respuesta…' : 'Pensando…'}
                    </span>
                    {phase === 'loading' && progress && (
                      <div className="max-w-xs">
                        <ProgressBar label="Descarga del modelo" percent={percent || null} />
                      </div>
                    )}
                  </div>
                ) : null)}
                {canCopy && (
                  <div className="mt-2 flex justify-end">
                    <CopyButton text={m.text} label={draftReference ? 'Copiar borrador' : 'Copiar'} className="px-2.5 py-1 text-xs" />
                  </div>
                )}
              </div>
            )
          })}
          <div ref={end} />
        </div>
        {error && (
          <div className="mx-4 mb-2 flex flex-wrap items-center justify-between gap-2 border-l-2 border-danger bg-paper p-3 text-sm text-danger">
            <span role="alert" className="flex-1">{error}</span>
            <div className="flex items-center gap-2">
              {lastFailed && (
                <Button className="px-2.5 py-1 text-xs" disabled={busy || !gpuReady} onClick={() => void send(lastFailed, true)}>
                  <RotateCcw size={13} /> Reintentar
                </Button>
              )}
              <Button className="px-2.5 py-1 text-xs" disabled={busy} onClick={clearAll}>
                <Trash2 size={13} /> Nueva conversación
              </Button>
            </div>
          </div>
        )}
        {attachmentNote && <p className="mx-4 mb-2 text-xs text-signal-ink">{attachmentNote}</p>}
        <form
          className="flex items-end gap-2 border-t border-ink p-3"
          onSubmit={(e) => {
            e.preventDefault()
            void send(draft)
          }}
        >
          <label className={`${fileLabelFocus} cursor-pointer grid min-h-11 min-w-11 place-items-center rounded-sm hover:bg-paper`} title="Adjuntar texto (.txt, .md, .csv, .json)">
            <Paperclip size={18} />
            <input
              type="file"
              accept=".txt,.md,.csv,.json,text/*"
              className="sr-only"
              aria-label="Adjuntar archivo de texto"
              disabled={busy}
              onChange={async (e) => {
                const file = e.target.files?.[0]
                if (file) {
                  const content = await file.text()
                  const clipped = content.length > MAX_ATTACH_CHARS
                  setDraft((prev) => `${prev}\n\n${content.slice(0, MAX_ATTACH_CHARS)}`.trim())
                  setAttachmentNote(
                    clipped
                      ? `Adjuntado ${file.name} (recortado a ${MAX_ATTACH_CHARS.toLocaleString('es')} caracteres para caber en el contexto local).`
                      : `Adjuntado ${file.name} (${content.length.toLocaleString('es')} caracteres).`,
                  )
                  textareaRef.current?.focus()
                }
                e.target.value = ''
              }}
            />
          </label>
          <textarea
            ref={textareaRef}
            aria-label={translator ? 'Texto a traducir' : 'Mensaje'}
            className={`${inputClass} min-w-0 flex-1 resize-none`}
            rows={3}
            value={draft}
            placeholder={translator ? 'Texto a traducir…' : 'Escribe tu mensaje…'}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void send(draft)
              }
            }}
          />
          {phase === 'generating' ? (
            <Button onClick={stop} aria-label="Detener respuesta" className="min-h-11 min-w-11"><Square size={16} aria-hidden="true" /></Button>
          ) : (
            <Button type="submit" variant="primary" aria-label={translator ? 'Traducir texto' : 'Enviar mensaje'} className="min-h-11 min-w-11" disabled={busy || !gpuReady || !draft.trim()}><Send size={16} aria-hidden="true" /></Button>
          )}
        </form>
      </div>
    </div>
  )
}
