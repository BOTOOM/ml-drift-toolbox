import { ArrowLeft, Cpu, Menu, Search, X, Zap } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react'
import { MODELS, totalMb } from './engines/models'
import { probeWebGpu, publish, subscribe, telemetry, type Accelerator } from './engines/runtime'
import { hasPlanner } from './lib/planners'
import { hasEducationEditor } from './lib/education'
import { AREAS, searchTools, TOOLS, toolModels, type AreaId, type Tool } from './tools/catalog'
import { AudioWorkspace } from './ui/AudioWorkspace'
import { ChatWorkspace } from './ui/ChatWorkspace'
import { inputClass } from './ui/common'
import { ModelCacheManager } from './ui/ModelCacheManager'
import { VisionWorkspace } from './ui/VisionWorkspace'
import { PlannerWorkspace } from './ui/PlannerWorkspace'
import { EducationWorkspace } from './ui/EducationWorkspace'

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

type AreaFilter = AreaId | 'all'
const areaFilters = [{ id: 'all' as const, name: 'Todas las áreas', emoji: '🧰' }, ...AREAS]

function AreaNavigation({ area, counts, select }: { area: AreaFilter; counts: Record<AreaFilter, number>; select: (area: AreaFilter) => void }) {
  return (
    <nav aria-label="Áreas del catálogo" className="space-y-1">
      {areaFilters.map((a) => (
        <button
          type="button"
          key={a.id}
          aria-pressed={area === a.id}
          onClick={() => select(a.id)}
          className={`flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-left text-sm lg:min-h-9 ${area === a.id ? 'bg-cyan-400/15 text-cyan-200' : 'text-slate-300 hover:bg-slate-900'}`}
        >
          <span aria-hidden="true">{a.emoji}</span>
          <span className="flex-1">{a.name}</span>
          <span className="text-xs text-slate-400">{counts[a.id]}</span>
        </button>
      ))}
    </nav>
  )
}

const formatMb = (bytes: number) => {
  const mb = bytes / 1e6
  return mb < 10 ? mb.toFixed(1) : mb.toFixed(0)
}

function TelemetryBar() {
  const t = useTelemetry()
  const percent = t.progress?.total ? Math.min(100, (t.progress.loaded / t.progress.total) * 100) : null
  const autoLabel = t.webGpu === 'available' ? 'Auto (WebGPU)' : t.webGpu === 'checking' ? 'Auto' : 'Auto (WASM)'
  const webGpuUnavailable = t.webGpu === 'not-supported' || t.webGpu === 'no-adapter'
  return (
    <div className="flex w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-2 text-xs text-slate-400 sm:w-auto">
      {t.progress ? (
        <div className="w-60 min-w-0 max-w-full" role="status">
          <div className="truncate">
            Descargando {t.progress.label} · {formatMb(t.progress.loaded)}
            {percent !== null ? ` / ${formatMb(t.progress.total)} MB (${percent.toFixed(0)}%)` : ' MB'}
          </div>
          <div className="mt-1 h-1.5 rounded-full bg-slate-800">
            <div className="h-full rounded-full bg-cyan-400 transition-all" style={{ width: `${percent ?? 30}%` }} />
          </div>
        </div>
      ) : (
        t.latencyMs > 0 && (
          <span className="hidden tabular-nums sm:inline" title={t.lastModel}>
            {t.latencyMs.toFixed(0)} ms · {(1000 / t.latencyMs).toFixed(1)} inf/s · {t.backend.toUpperCase()}
          </span>
        )
      )}
      <label className="flex min-w-0 flex-wrap items-center gap-1.5" title="Acelerador para los modelos locales">
        {t.accelerator === 'wasm' || webGpuUnavailable ? <Cpu size={14} aria-hidden="true" /> : <Zap size={14} aria-hidden="true" />}
        <span>Acelerador</span>
        <select aria-label="Acelerador" aria-describedby={webGpuUnavailable ? 'gpu-unavailable' : undefined} className={`${inputClass} min-h-11 max-w-full sm:min-h-0`} value={t.accelerator} onChange={(e) => publish({ accelerator: e.target.value as Accelerator, fallback: null })}>
          <option value="auto">{autoLabel}</option>
          <option value="webgpu" disabled={t.webGpu !== 'available'}>GPU (WebGPU)</option>
          <option value="wasm">CPU (WebAssembly)</option>
        </select>
        {webGpuUnavailable && <span id="gpu-unavailable" className="sr-only">{t.webGpu === 'no-adapter' ? 'No se encontró un adaptador WebGPU.' : 'El navegador no admite WebGPU.'}</span>}
      </label>
    </div>
  )
}

function FallbackNotice() {
  const { fallback, webGpu } = useTelemetry()
  const reason = fallback?.reason === 'compile-failed' ? 'No se pudo iniciar WebGPU.'
    : fallback?.reason === 'wasm-only' ? 'Este modelo requiere WASM.'
    : webGpu === 'not-supported' ? 'El navegador no admite WebGPU.' : 'No se encontró un adaptador WebGPU.'
  return (
    <div role="status">
      {fallback && <p className="mb-4 rounded-xl border border-amber-400/25 bg-amber-400/10 p-3 text-sm text-amber-100">
        {fallback.model} se ejecuta en WASM (CPU). {reason}
      </p>}
    </div>
  )
}

function ToolCard({ tool, onOpen }: { tool: Tool; onOpen: (event: MouseEvent<HTMLAnchorElement>) => void }) {
  const models = toolModels(tool)
  const size = models.reduce((s, m) => s + totalMb(m), 0)
  return (
    <a href={`#/t/${tool.id}`} onClick={onOpen} className="group flex flex-col rounded-2xl border border-slate-800 bg-slate-900/60 p-4 transition hover:-translate-y-0.5 hover:border-cyan-400/60 hover:bg-slate-900">
      <span className="text-2xl" aria-hidden="true">{AREAS.find((a) => a.id === tool.area)!.emoji}</span>
      <h4 className="mt-2 font-semibold text-slate-100 group-hover:text-cyan-200">{tool.title}</h4>
      <p className="mt-1 flex-1 text-sm text-slate-400">{tool.description}</p>
      <p className="mt-3 text-xs text-slate-400">
        {hasEducationEditor(tool.id) ? 'Editor manual · chat opcional' :
          hasPlanner(tool.id) ? 'Cálculo local · chat opcional' : tool.kind === 'chat' ? 'Modelo de lenguaje local' : models.length ? `${models.map((m) => MODELS[m].name).join(' + ')} · ${size.toFixed(0)} MB` : 'Sin descarga de modelo'}
      </p>
    </a>
  )
}

export function App() {
  const hash = useHash()
  const [query, setQuery] = useState('')
  const [area, setArea] = useState<AreaFilter>('all')
  const [menuOpen, setMenuOpen] = useState(false)
  const results = useRef<HTMLHeadingElement>(null)
  const header = useRef<HTMLElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const menu = useRef<HTMLDialogElement>(null)
  const menuTrigger = useRef<HTMLButtonElement>(null)
  const closeMenu = useRef<HTMLButtonElement>(null)
  const previous = useRef<{ y: number; href: string } | null>(null)
  const revealOnReturn = useRef(false)
  const tool = TOOLS.find((t) => hash === `#/t/${t.id}`)
  const matching = searchTools(query)
  const counts = Object.fromEntries(areaFilters.map(({ id }) => [id, 0])) as Record<AreaFilter, number>
  counts.all = matching.length
  for (const item of matching) counts[item.area]++
  const visible = area === 'all' ? matching : matching.filter((item) => item.area === area)
  const activeArea = areaFilters.find((item) => item.id === area)!
  const hasQuery = !!query.trim()

  useEffect(() => {
    void probeWebGpu()
    const desktop = matchMedia('(min-width: 64rem)')
    const closeOnDesktop = () => { if (desktop.matches) menu.current?.close() }
    desktop.addEventListener('change', closeOnDesktop)
    return () => desktop.removeEventListener('change', closeOnDesktop)
  }, [])

  function revealResults() {
    const heading = results.current
    if (!heading) return
    const top = heading.getBoundingClientRect().top + window.scrollY - (header.current?.offsetHeight ?? 0) - 16
    window.scrollTo({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }

  useLayoutEffect(() => {
    publish({ fallback: null, latencyMs: 0, lastModel: '', backend: '' })
    if (tool) {
      window.scrollTo({ top: 0, behavior: 'instant' })
      return
    }
    if (revealOnReturn.current) {
      revealOnReturn.current = false
      revealResults()
      return
    }
    if (previous.current) {
      const { y, href } = previous.current
      previous.current = null
      window.scrollTo({ top: y, behavior: 'instant' })
      document.querySelector<HTMLAnchorElement>(`a[href="${href}"]`)?.focus({ preventScroll: true })
    }
  }, [tool])

  function markTool(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    previous.current = { y: window.scrollY, href: event.currentTarget.hash }
  }

  function showAreas() {
    menu.current?.showModal()
    setMenuOpen(true)
    closeMenu.current?.focus()
  }

  function select(next: AreaFilter) {
    setArea(next)
    menu.current?.close()
    if (tool) {
      previous.current = null
      revealOnReturn.current = true
      location.hash = ''
    } else {
      revealResults()
    }
  }

  function updateQuery(next: string) {
    setQuery(next)
    if (tool) {
      previous.current = null
      revealOnReturn.current = true
      location.hash = ''
    } else if (results.current && results.current.getBoundingClientRect().top < (header.current?.offsetHeight ?? 0)) {
      revealResults()
    }
  }

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="hidden border-r border-slate-800 p-4 lg:sticky lg:top-0 lg:block lg:h-screen lg:overflow-auto">
        <div className="mb-6 flex items-center justify-between">
          <a href="#" onClick={(event) => { event.preventDefault(); select('all') }} className="text-lg font-bold text-slate-50">
            ML Drift <span className="text-cyan-300">Toolbox</span>
          </a>
        </div>
        <AreaNavigation area={area} counts={counts} select={select} />
      </aside>

      <dialog
        ref={menu}
        id="area-menu"
        aria-labelledby="area-menu-title"
        onClose={() => { setMenuOpen(false); menuTrigger.current?.focus({ preventScroll: true }) }}
        onKeyDown={(event) => {
          if (event.key !== 'Tab') return
          const buttons = event.currentTarget.querySelectorAll('button')
          const first = buttons[0]
          const last = buttons[buttons.length - 1]
          if (document.activeElement !== (event.shiftKey ? first : last)) return
          event.preventDefault()
          const next = event.shiftKey ? last : first
          next.focus()
        }}
        className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-auto bg-slate-950 p-4 text-slate-200"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 id="area-menu-title" className="text-lg font-bold">Áreas del catálogo</h2>
          <button ref={closeMenu} type="button" className="grid size-11 place-items-center rounded-lg" onClick={() => menu.current?.close()} aria-label="Cerrar menú de áreas"><X aria-hidden="true" /></button>
        </div>
        <AreaNavigation area={area} counts={counts} select={select} />
      </dialog>

      <main className="min-w-0">
        <header ref={header} className="sticky top-0 z-20 flex items-center gap-2 border-b border-slate-800 bg-slate-950/95 px-4 py-2 backdrop-blur">
          <button ref={menuTrigger} type="button" className="inline-flex min-h-11 min-w-11 shrink-0 items-center gap-1.5 rounded-lg bg-slate-800 px-2.5 text-sm text-slate-200 lg:hidden" onClick={showAreas} aria-haspopup="dialog" aria-controls="area-menu" aria-expanded={menuOpen}><Menu size={18} aria-hidden="true" /> Áreas</button>
          <div className="relative min-w-0 flex-1 sm:max-w-sm">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input
              ref={search}
              type="search"
              aria-label="Buscar herramientas"
              className={`${inputClass} min-h-11 w-full pl-9 sm:min-h-9`}
              placeholder="Buscar herramienta…"
              value={query}
              onChange={(e) => updateQuery(e.target.value)}
            />
          </div>
          <ModelCacheManager />
        </header>

        <div className="p-4 lg:p-6">
          {tool ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <a href="#" className="inline-flex min-h-11 min-w-11 items-center gap-1 text-sm text-slate-300 hover:text-cyan-200"><ArrowLeft size={14} aria-hidden="true" /> Volver al catálogo</a>
                {tool.kind !== 'chat' && <TelemetryBar />}
              </div>
              <h1 className="mt-2 text-2xl font-bold text-slate-50">{tool.title}</h1>
              <p className="mb-4 text-sm text-slate-400">{tool.description}</p>
              {tool.kind !== 'chat' && <FallbackNotice />}
              <ToolView key={tool.id} tool={tool} />
            </>
          ) : (
            <>
              <div className="mb-5 rounded-3xl border border-slate-800 bg-gradient-to-br from-cyan-500/15 via-slate-900 to-violet-500/10 p-5 sm:p-6">
                <h1 className="text-2xl font-bold text-slate-50 sm:text-3xl">{TOOLS.length} herramientas de IA en tu navegador</h1>
                <p className="mt-2 max-w-2xl text-sm text-slate-300">Busca o elige una de las {AREAS.length} áreas. Abre una herramienta para trabajar con fotos, video, audio o texto, o usa un ejemplo cuando esté disponible.</p>
                <p className="mt-2 max-w-2xl text-sm text-slate-300">Algunas herramientas descargan un modelo la primera vez. Tus fotos, videos, audios y textos se procesan en tu dispositivo y no se envían a un servidor.</p>
              </div>
              <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
                <h2 ref={results} className="text-xl font-semibold text-slate-100">Resultados del catálogo</h2>
                <span aria-live="polite" aria-atomic="true" className="text-sm text-slate-300">{visible.length} {visible.length === 1 ? 'herramienta' : 'herramientas'}</span>
                <span className="rounded-full border border-cyan-400/30 bg-cyan-400/10 px-3 py-1 text-sm text-cyan-200">{activeArea.name}</span>
              </div>
              {(hasQuery || area !== 'all') && (
                <div className="mb-4 flex flex-wrap gap-2">
                  {hasQuery && <button type="button" className="min-h-11 rounded-lg bg-slate-800 px-3 text-sm" onClick={() => { updateQuery(''); search.current?.focus({ preventScroll: true }) }}>Limpiar búsqueda</button>}
                  {area !== 'all' && <button type="button" className="min-h-11 rounded-lg bg-slate-800 px-3 text-sm" onClick={() => select('all')}>Quitar filtro de área</button>}
                </div>
              )}
              {AREAS.filter((a) => visible.some((t) => t.area === a.id)).map((a) => (
                <section key={a.id} className="mb-8">
                  <h3 className="mb-3 text-lg font-semibold text-slate-200"><span aria-hidden="true">{a.emoji}</span> {a.name}</h3>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {visible.filter((t) => t.area === a.id).map((t) => <ToolCard key={t.id} tool={t} onOpen={markTool} />)}
                  </div>
                </section>
              ))}
              {!visible.length && (
                <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
                  <p className="font-semibold">No encontramos herramientas {area === 'all' ? 'para tu búsqueda' : `en «${activeArea.name}» con esta búsqueda`}.</p>
                  <p className="mt-1 text-sm text-slate-300">{area === 'all' ? 'Prueba con otra palabra o limpia la búsqueda.' : 'Prueba con otra palabra o quita el filtro para buscar en todas las áreas.'}</p>
                </div>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  )
}

function ToolView({ tool }: { tool: Tool }) {
  if (tool.kind === 'chat' && hasEducationEditor(tool.id)) return <EducationWorkspace id={tool.id} tool={tool} />
  if (tool.kind === 'chat' && hasPlanner(tool.id)) return <PlannerWorkspace id={tool.id} tool={tool} />
  if (tool.kind === 'vision') return <VisionWorkspace task={tool.task} sample={tool.sample} />
  if (tool.kind === 'audio') return <AudioWorkspace task={tool.task} diarize={tool.diarize} sample={tool.sample} />
  return <ChatWorkspace system={tool.system} starters={tool.starters} translator={tool.translator} />
}
