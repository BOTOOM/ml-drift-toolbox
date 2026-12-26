import { ArrowLeft, Cpu, Menu, Search, X, Zap } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { MODELS, totalMb } from './engines/models'
import { hasWebGpu, publish, subscribe, telemetry, type Accelerator } from './engines/runtime'
import { AREAS, TOOLS, toolModels, type AreaId, type Tool } from './tools/catalog'
import { AudioWorkspace } from './ui/AudioWorkspace'
import { ChatWorkspace } from './ui/ChatWorkspace'
import { inputClass } from './ui/common'
import { VisionWorkspace } from './ui/VisionWorkspace'

const useHash = () =>
  useSyncExternalStore(
    (change) => {
      window.addEventListener('hashchange', change)
      return () => window.removeEventListener('hashchange', change)
    },
    () => location.hash,
  )

const useTelemetry = () => {
  useSyncExternalStore(subscribe, () => telemetry.version)
  return telemetry
}

const normalizeText = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

function TelemetryBar() {
  const t = useTelemetry()
  const percent = t.progress?.total ? Math.min(100, (t.progress.loaded / t.progress.total) * 100) : 0
  return (
    <div className="flex items-center gap-3 text-xs text-slate-400">
      {t.progress ? (
        <div className="w-56">
          <div className="truncate">
            Descargando {t.progress.label} · {(t.progress.loaded / 1e6).toFixed(0)} MB
            {percent ? ` (${percent.toFixed(0)}%)` : ''}
          </div>
          <div className="mt-1 h-1.5 rounded-full bg-slate-800">
            <div className="h-full rounded-full bg-cyan-400 transition-all" style={{ width: `${percent || 30}%` }} />
          </div>
        </div>
      ) : (
        t.latencyMs > 0 && (
          <span className="hidden tabular-nums sm:inline" title={t.lastModel}>
            {t.latencyMs.toFixed(0)} ms · {(1000 / t.latencyMs).toFixed(1)} inf/s · {t.backend.toUpperCase()}
          </span>
        )
      )}
      <label className="flex items-center gap-1.5" title="Acelerador para los modelos .tflite">
        {t.accelerator === 'wasm' ? <Cpu size={14} /> : <Zap size={14} />}
        <select className={inputClass} value={t.accelerator} onChange={(e) => publish({ accelerator: e.target.value as Accelerator })}>
          <option value="auto">Auto{hasWebGpu() ? ' (WebGPU)' : ' (CPU)'}</option>
          <option value="webgpu" disabled={!hasWebGpu()}>WebGPU</option>
          <option value="wasm">WASM (CPU)</option>
        </select>
      </label>
    </div>
  )
}

function ToolCard({ tool }: { tool: Tool }) {
  const models = toolModels(tool)
  const size = models.reduce((s, m) => s + totalMb(m), 0)
  return (
    <a href={`#/t/${tool.id}`} className="group flex flex-col rounded-2xl border border-slate-800 bg-slate-900/60 p-4 transition hover:-translate-y-0.5 hover:border-cyan-400/60 hover:bg-slate-900">
      <span className="text-2xl">{AREAS.find((a) => a.id === tool.area)!.emoji}</span>
      <h3 className="mt-2 font-semibold text-slate-100 group-hover:text-cyan-200">{tool.title}</h3>
      <p className="mt-1 flex-1 text-sm text-slate-400">{tool.description}</p>
      <p className="mt-3 text-xs text-slate-500">
        {tool.kind === 'chat' ? 'LLM local' : models.length ? `${models.map((m) => MODELS[m].name).join(' + ')} · ${size.toFixed(0)} MB` : 'Sin modelo · instantáneo'}
      </p>
    </a>
  )
}

export function App() {
  const hash = useHash()
  const [query, setQuery] = useState('')
  const [area, setArea] = useState<AreaId | 'all'>('all')
  const [open, setOpen] = useState(false)
  const tool = TOOLS.find((t) => hash === `#/t/${t.id}`)

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [hash])

  const select = (next: AreaId | 'all') => {
    setArea(next)
    setOpen(false)
    location.hash = ''
  }

  const q = normalizeText(query)
  const visible = TOOLS.filter((t) => (area === 'all' || t.area === area) && normalizeText(`${t.title} ${t.description}`).includes(q))

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[260px_minmax(0,1fr)]">
      <aside className={`${open ? 'fixed inset-0 z-30 block overflow-auto bg-slate-950' : 'hidden'} border-r border-slate-800 p-4 lg:sticky lg:top-0 lg:block lg:h-screen lg:overflow-auto`}>
        <div className="mb-6 flex items-center justify-between">
          <a href="#" onClick={() => select('all')} className="text-lg font-bold text-slate-50">
            ML Drift <span className="text-cyan-300">Toolbox</span>
          </a>
          <button type="button" className="lg:hidden" onClick={() => setOpen(false)} aria-label="Cerrar menú"><X /></button>
        </div>
        <nav className="space-y-1">
          {[{ id: 'all' as const, name: 'Todas', emoji: '🧰' }, ...AREAS].map((a) => (
            <button
              type="button"
              key={a.id}
              onClick={() => select(a.id)}
              className={`flex w-full cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-left text-sm ${area === a.id && !tool ? 'bg-cyan-400/15 text-cyan-200' : 'text-slate-300 hover:bg-slate-900'}`}
            >
              <span>{a.emoji}</span>
              <span className="flex-1">{a.name}</span>
              <span className="text-xs text-slate-500">{a.id === 'all' ? TOOLS.length : TOOLS.filter((t) => t.area === a.id).length}</span>
            </button>
          ))}
        </nav>
        <p className="mt-6 text-xs leading-relaxed text-slate-500">
          La inferencia corre en tu navegador con LiteRT + ML Drift. Los modelos se descargan de Hugging Face la primera vez; tus archivos no salen del equipo.
        </p>
      </aside>

      <main className="min-w-0">
        <header className="sticky top-0 z-20 flex flex-wrap items-center gap-3 border-b border-slate-800 bg-slate-950/90 px-4 py-3 backdrop-blur">
          <button type="button" className="lg:hidden" onClick={() => setOpen(true)} aria-label="Abrir menú"><Menu /></button>
          <label className="relative min-w-40 flex-1 sm:max-w-sm">
            <Search size={15} className="absolute left-3 top-2.5 text-slate-500" />
            <input
              className={`${inputClass} w-full pl-9`}
              placeholder="Buscar herramienta…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                if (tool) location.hash = ''
              }}
            />
          </label>
          <div className="ml-auto"><TelemetryBar /></div>
        </header>

        <div className="p-4 lg:p-6">
          {tool ? (
            <>
              <a href="#" className="inline-flex items-center gap-1 text-sm text-slate-400 hover:text-cyan-200"><ArrowLeft size={14} /> Volver</a>
              <h1 className="mt-2 text-2xl font-bold text-slate-50">{tool.title}</h1>
              <p className="mb-4 text-sm text-slate-400">{tool.description}</p>
              <ToolView key={tool.id} tool={tool} />
            </>
          ) : (
            <>
              <div className="mb-6 rounded-3xl border border-slate-800 bg-gradient-to-br from-cyan-500/15 via-slate-900 to-violet-500/10 p-6">
                <h1 className="text-3xl font-bold text-slate-50">{TOOLS.length} herramientas de IA que corren en tu equipo</h1>
                <p className="mt-2 max-w-2xl text-sm text-slate-300">Visión, video, cámara en vivo, audio y chat para {AREAS.length} áreas. Cada herramienta trae un ejemplo para probarla con un clic.</p>
              </div>
              {AREAS.filter((a) => visible.some((t) => t.area === a.id)).map((a) => (
                <section key={a.id} className="mb-8">
                  <h2 className="mb-3 text-lg font-semibold text-slate-200">{a.emoji} {a.name}</h2>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {visible.filter((t) => t.area === a.id).map((t) => <ToolCard key={t.id} tool={t} />)}
                  </div>
                </section>
              ))}
              {!visible.length && <p className="text-slate-400">No hay herramientas con ese nombre.</p>}
            </>
          )}
        </div>
      </main>
    </div>
  )
}

function ToolView({ tool }: { tool: Tool }) {
  if (tool.kind === 'vision') return <VisionWorkspace task={tool.task} sample={tool.sample} />
  if (tool.kind === 'audio') return <AudioWorkspace task={tool.task} diarize={tool.diarize} sample={tool.sample} />
  return <ChatWorkspace system={tool.system} starters={tool.starters} translator={tool.translator} />
}
