import { Paperclip, Send, Square, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createChat, type Chat } from '../engines/llm'
import { LLMS } from '../engines/models'
import { hasWebGpu } from '../engines/runtime'
import { Button, Card, errorText, Field, inputClass } from './common'

const LANGUAGES = ['español', 'inglés', 'portugués', 'francés', 'alemán', 'italiano', 'chino', 'japonés']

export function ChatWorkspace({ system, starters, translator }: { system: string; starters: string[]; translator?: boolean }) {
  const [modelId, setModelId] = useState(LLMS[0].id)
  const [custom, setCustom] = useState<File | null>(null)
  const [messages, setMessages] = useState<{ role: 'user' | 'assistant'; text: string }[]>([])
  const [draft, setDraft] = useState('')
  const [target, setTarget] = useState('inglés')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const chat = useRef<Chat | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const model = LLMS.find((m) => m.id === modelId)!

  function reset() {
    chat.current?.close()
    chat.current = null
  }

  useEffect(() => reset, [])
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' })
  }, [messages])

  async function send(text: string) {
    if (!text.trim() || busy) return
    setBusy(true)
    setError('')
    setDraft('')
    setMessages((m) => [...m, { role: 'user', text }, { role: 'assistant', text: '' }])
    const answer = (value: string) => setMessages((m) => [...m.slice(0, -1), { role: 'assistant', text: value }])
    try {
      // Each translation is independent, so earlier ones must not leak into it.
      if (translator) reset()
      const current = (chat.current ??= await createChat(custom ?? model, system))
      try {
        await current.send(translator ? `Traduce al ${target}:\n${text}` : text, answer)
      } catch (e) {
        if (!current.spent) throw e
      }
      if (current.spent && chat.current === current) reset()
    } catch (e) {
      console.error(e)
      reset()
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  function stop() {
    chat.current?.stop()
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex min-h-[60vh] flex-col rounded-2xl border border-slate-800 bg-slate-900/60">
        <div className="flex-1 space-y-3 overflow-auto p-4">
          {messages.length === 0 && (
            <div className="space-y-2">
              <p className="text-sm text-slate-400">Prueba con:</p>
              {starters.map((s) => (
                <Button key={s} className="mr-2 text-left" onClick={() => setDraft(s)}>{s}</Button>
              ))}
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm ${m.role === 'user' ? 'ml-auto bg-cyan-400/15 text-cyan-50' : 'bg-slate-800 text-slate-200'}`}>
              {m.text || <span className="animate-pulse text-slate-400">Pensando… (la primera vez se descarga el modelo)</span>}
            </div>
          ))}
          <div ref={end} />
        </div>
        {error && <p className="mx-4 mb-2 rounded-xl bg-rose-500/15 p-3 text-sm text-rose-200">{error}</p>}
        {translator && (
          <div className="px-3 pb-3">
            <Field label="Traducir al">
              <select className={`${inputClass} min-h-11 sm:min-h-0`} value={target} onChange={(e) => setTarget(e.target.value)}>
                {LANGUAGES.map((l) => <option key={l}>{l}</option>)}
              </select>
            </Field>
          </div>
        )}
        <form
          className="flex items-end gap-2 border-t border-slate-800 p-3"
          onSubmit={(e) => {
            e.preventDefault()
            void send(draft)
          }}
        >
          <label className="cursor-pointer rounded-xl p-2.5 text-slate-400 hover:bg-slate-800" title="Adjuntar texto (.txt, .md, .csv)">
            <Paperclip size={18} />
            <input
              type="file"
              accept=".txt,.md,.csv,.json,text/*"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0]
                if (file) setDraft(`${draft}\n\n${(await file.text()).slice(0, 8000)}`.trim())
                e.target.value = ''
              }}
            />
          </label>
          <textarea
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
          {busy ? (
            <Button onClick={stop} aria-label="Detener respuesta" className="min-h-11 min-w-11"><Square size={16} aria-hidden="true" /></Button>
          ) : (
            <Button type="submit" variant="primary" aria-label={translator ? 'Traducir texto' : 'Enviar mensaje'} className="min-h-11 min-w-11" disabled={!draft.trim()}><Send size={16} aria-hidden="true" /></Button>
          )}
        </form>
      </div>
      <div className="space-y-3">
        <Card title="Modelo local">
          <div className="space-y-3">
            <select
              className={`${inputClass} w-full`}
              value={modelId}
              disabled={busy}
              onChange={(e) => {
                reset()
                setCustom(null)
                setModelId(e.target.value)
              }}
            >
              {LLMS.map((m) => <option key={m.id} value={m.id}>{m.label} · {m.mb} MB</option>)}
            </select>
            <p className="text-xs text-slate-500">{custom ? `Usando ${custom.name}` : model.note}</p>
            <label className="block cursor-pointer text-xs text-cyan-300 hover:underline">
              …o usar un archivo .litertlm propio
              <input type="file" accept=".litertlm,.task" className="hidden" onChange={(e) => { reset(); setCustom(e.target.files?.[0] ?? null) }} />
            </label>
            <Button onClick={() => { reset(); setMessages([]) }} disabled={busy}>
              <Trash2 size={14} /> Nueva conversación
            </Button>
            {!hasWebGpu() && <p className="text-xs text-amber-300">Este navegador no tiene WebGPU: el chat necesita Chrome o Edge recientes.</p>}
            <p className="text-xs text-slate-500">Los modelos pequeños pueden equivocarse. Verifica cifras, normas y textos legales.</p>
          </div>
        </Card>
      </div>
    </div>
  )
}
