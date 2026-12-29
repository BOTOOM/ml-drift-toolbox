import { Paperclip, RotateCcw, Send, Square, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createChat, formatLlmError, type Chat } from '../engines/llm'
import { LLMS } from '../engines/models'
import { subscribe, telemetry } from '../engines/runtime'
import { Button, Card, CopyButton, fileLabelFocus, formatProgressText, inputClass, useDownloadProgress } from './common'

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
  starters: string[]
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
    chat.current?.close()
    chat.current = null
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
    if (hasReference && scroller) scroller.scrollTop = messages.length ? scroller.scrollHeight : 0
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
    if (!isRetry) setDraft('')
    setMessages((m) => (isRetry ? [...m, { role: 'assistant', text: '' }] : [...m, { role: 'user', text: clean }, { role: 'assistant', text: '' }]))
    let latest = ''
    const answer = (value: string) => {
      latest = value
      if (!request.signal.aborted) setMessages((m) => [...m.slice(0, -1), { role: 'assistant', text: value }])
    }
    try {
      // Each translation is independent, so earlier ones must not leak into it.
      if (translator) reset()
      let current = chat.current
      if (!current) {
        setPhase('loading')
        current = await createChat(custom ?? model, system)
        if (request.signal.aborted) {
          current.close()
          return
        }
        chat.current = current
      }
      setPhase('generating')
      try {
        await current.send(translator ? `Traduce al ${target}:\n${clean}` : clean, answer)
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
      if (current.spent && chat.current === current) reset()
    } catch (e) {
      if (request.signal.aborted) return
      reset()
      setMessages((m) => m.slice(0, -1))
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
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-3 xl:col-start-2 xl:row-start-1">
        <Card title="Modelo local">
          <div className="space-y-3">
            <select
              className={`${inputClass} w-full`}
              aria-label="Modelo local"
              value={modelId}
              disabled={busy}
              onChange={(e) => {
                reset()
                setCustom(null)
                setError('')
                setLastFailed(null)
                setModelId(e.target.value)
              }}
            >
              {LLMS.map((m) => <option key={m.id} value={m.id}>{m.label} · {m.mb} MB</option>)}
            </select>
            <p className="text-xs text-slate-500">
              {custom ? (
                <>
                  Usando {custom.name}{' '}
                  <button
                    type="button"
                    disabled={busy}
                    className="cursor-pointer text-cyan-300 hover:underline disabled:opacity-40"
                    onClick={() => {
                      reset()
                      setCustom(null)
                      setError('')
                    }}
                  >
                    (volver al catálogo)
                  </button>
                </>
              ) : model.note}
            </p>
            <label className={`${fileLabelFocus} block cursor-pointer rounded text-xs text-cyan-300 hover:underline`}>
              …o usar un archivo .litertlm propio
              <input
                type="file"
                accept=".litertlm,.task"
                className="sr-only"
                aria-label="Usar un archivo de modelo propio"
                disabled={busy}
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null
                  if (file) {
                    reset()
                    setError('')
                    setLastFailed(null)
                    setCustom(file)
                  }
                  e.target.value = ''
                }}
              />
            </label>
            <Button onClick={clearAll} disabled={busy}>
              <Trash2 size={14} /> Nueva conversación
            </Button>
            {!gpuReady && (
              <p role="status" className="text-xs text-amber-300">
                {webGpu === 'checking' ? 'Comprobando WebGPU…'
                  : webGpu === 'not-supported' ? 'El navegador no admite WebGPU. El chat local necesita un navegador compatible.'
                  : 'Sin adaptador WebGPU activo: el chat local requiere Chrome o Edge con aceleración por hardware. Las herramientas de visión y audio sí funcionan en CPU.'}
              </p>
            )}
            <p className="text-xs text-slate-500">Los modelos pequeños pueden equivocarse. Verifica cifras, normas y textos legales.</p>
          </div>
        </Card>
      </div>
      <div ref={conversation} className={`flex ${hasReference ? 'h-[min(100dvh-9rem,48rem)] min-h-[26rem] scroll-mt-30 lg:scroll-mt-20' : 'min-h-[60vh]'} flex-col rounded-2xl border border-slate-800 bg-slate-900/60 xl:col-start-1 xl:row-start-1`}>
        {draftReference}
        {translator && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-2.5 text-sm">
            <span className="text-slate-400">Cada traducción se ejecuta de forma independiente.</span>
            <label className="flex items-center gap-2 text-slate-300">
              <span>Traducir al</span>
              <select className={inputClass} value={target} disabled={busy} onChange={(e) => setTarget(e.target.value)}>
                {LANGUAGES.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </label>
          </div>
        )}
        <div className="flex-1 space-y-3 overflow-auto p-4">
          {messages.length === 0 && (
            <div className="space-y-2">
              <p className="text-sm text-slate-400">Prueba con:</p>
              <div className="flex flex-wrap gap-2">
                {starters.map((s) => (
                  <Button
                    key={s}
                    className="text-left"
                    onClick={() => {
                      setDraft(s)
                      textareaRef.current?.focus()
                    }}
                  >
                    {s}
                  </Button>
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
                className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm ${
                  m.role === 'user'
                    ? 'ml-auto bg-cyan-400/15 text-cyan-50'
                    : m.stopped
                      ? 'bg-slate-800/60 italic text-slate-400'
                      : 'bg-slate-800 text-slate-200'
                }`}
              >
                {draftReference && m.role === 'assistant' && !m.stopped && (
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide">Borrador del modelo</p>
                )}
                {m.text || (isPending ? (
                  <div className="space-y-1.5">
                    <span role="status" className="text-slate-300">
                      {phase === 'loading' ? `${progress ? formatProgressText(progress) : 'Cargando el modelo…'} La carga no se puede cancelar desde el chat.`
                        : phase === 'stopping' ? 'Deteniendo la respuesta…' : 'Pensando…'}
                    </span>
                    {phase === 'loading' && progress && (
                      <div className="h-1.5 w-full max-w-xs rounded-full bg-slate-700">
                        <div className="h-full rounded-full bg-cyan-400 transition-all" style={{ width: `${percent || 30}%` }} />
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
          <div className="mx-4 mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-rose-500/15 p-3 text-sm text-rose-200">
            <span role="alert" className="flex-1">{error}</span>
            {lastFailed && (
              <Button className="px-2.5 py-1 text-xs" disabled={busy || !gpuReady} onClick={() => void send(lastFailed, true)}>
                <RotateCcw size={13} /> Reintentar
              </Button>
            )}
          </div>
        )}
        {attachmentNote && <p className="mx-4 mb-2 text-xs text-amber-300">{attachmentNote}</p>}
        <form
          className="flex items-end gap-2 border-t border-slate-800 p-3"
          onSubmit={(e) => {
            e.preventDefault()
            void send(draft)
          }}
        >
          <label className={`${fileLabelFocus} cursor-pointer rounded-xl p-2.5 text-slate-400 hover:bg-slate-800`} title="Adjuntar texto (.txt, .md, .csv, .json)">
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
