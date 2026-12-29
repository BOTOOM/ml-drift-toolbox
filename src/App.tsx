import { ArrowLeft, ArrowRight, AudioLines, Cpu, Menu, MessageSquare, ScanEye, Search, X, Zap } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react'
import { MODELS, totalMb } from './engines/models'
import { probeWebGpu, publish, subscribe, telemetry, type Accelerator } from './engines/runtime'
import { hasPlanner } from './lib/planners'
import { hasEducationEditor } from './lib/education'
import { AREAS, searchTools, TOOLS, toolModels, type AreaId, type Tool } from './tools/catalog'
import { AudioWorkspace } from './ui/AudioWorkspace'
import { ChatWorkspace } from './ui/ChatWorkspace'
import { Mark } from './ui/Brand'
import { Button, inputClass, ProgressBar } from './ui/common'
import { ModelCacheManager } from './ui/ModelCacheManager'
import { PHOTO_SAMPLES, sampleUrl } from './ui/samples'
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
const areaFilters = [{ id: 'all' as const, name: 'Todas las áreas' }, ...AREAS]
const areaNumber = (id: AreaFilter) => (id === 'all' ? '00' : String(AREAS.findIndex((a) => a.id === id) + 1).padStart(2, '0'))

const KINDS = {
  vision: { name: 'Foto y video', Icon: ScanEye },
  audio: { name: 'Audio', Icon: AudioLines },
  chat: { name: 'Texto', Icon: MessageSquare },
}
type KindFilter = Tool['kind'] | 'all'

const FEATURED = [
  { id: 'trafico', hint: 'Cuenta vehículos en un video' },
  { id: 'ladrillos', hint: 'Rodea un ladrillo y cuéntalos todos' },
  { id: 'recibos', hint: 'Lee un recibo y su total' },
  { id: 'anonimizar', hint: 'Difumina rostros antes de compartir' },
]

function AreaNavigation({ area, counts, select }: { area: AreaFilter; counts: Record<string, number>; select: (area: AreaFilter) => void }) {
  return (
    <nav aria-label="Áreas del catálogo" className="border-t border-line">
      {areaFilters.map((a) => (
        <button
          type="button"
          key={a.id}
          aria-pressed={area === a.id}
          onClick={() => select(a.id)}
          className={`flex min-h-11 w-full cursor-pointer items-center gap-3 border-b border-line px-2 py-1.5 text-left text-sm lg:min-h-9 ${area === a.id ? 'bg-ink text-panel' : 'hover:bg-panel'}`}
        >
          <span aria-hidden="true" className={`font-mono text-xs ${area === a.id ? 'text-signal' : 'text-muted'}`}>{areaNumber(a.id)}</span>
          <span className="flex-1">{a.name}</span>
          <span className="font-mono text-xs tabular-nums opacity-70">{counts[a.id] ?? 0}</span>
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
    <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 font-mono text-xs">
      {t.progress ? (
        <div className="w-[26rem] min-w-0 max-w-full max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:z-30 max-sm:w-auto max-sm:border-t max-sm:border-ink max-sm:bg-paper max-sm:px-4 max-sm:pt-2 max-sm:pb-3" role="status">
          <div>
            Descargando {t.progress.label} · {formatMb(t.progress.loaded)}
            {percent !== null ? ` / ${formatMb(t.progress.total)} MB (${percent.toFixed(0)}%)` : ' MB'}
          </div>
          <div className="mt-1">
            <ProgressBar label="Descarga del modelo" percent={percent} />
          </div>
        </div>
      ) : (
        t.latencyMs > 0 && (
          <span className="hidden text-muted tabular-nums sm:inline" title={t.lastModel}>
            {t.latencyMs.toFixed(0)} ms · {(1000 / t.latencyMs).toFixed(1)} inf/s · {t.backend.toUpperCase()}
          </span>
        )
      )}
      <label className="flex min-w-0 flex-wrap items-center gap-1.5" title="Acelerador para los modelos locales">
        {t.accelerator === 'wasm' || webGpuUnavailable ? <Cpu size={14} aria-hidden="true" /> : <Zap size={14} aria-hidden="true" />}
        <span className="label">Acelerador</span>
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
      {fallback && <p className="mb-4 border-l-2 border-signal bg-panel p-3 text-sm">
        {fallback.model} se ejecuta en WASM (CPU). {reason}
      </p>}
    </div>
  )
}

function ToolRow({ tool, onOpen }: { tool: Tool; onOpen: (event: MouseEvent<HTMLAnchorElement>) => void }) {
  const models = toolModels(tool)
  const size = models.reduce((s, m) => s + totalMb(m), 0)
  const { Icon, name } = KINDS[tool.kind]
  return (
    <a href={`#/t/${tool.id}`} onClick={onOpen} className="group flex min-w-0 flex-col border-r border-b border-line bg-panel p-4 transition-colors hover:bg-ink hover:text-panel">
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-base leading-snug font-semibold">{tool.title}</h3>
        <ArrowRight size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-muted transition-transform group-hover:translate-x-1 group-hover:text-signal" />
      </div>
      <p className="mt-1 flex-1 text-sm text-muted group-hover:text-panel/80">{tool.description}</p>
      <p className="label mt-4 flex items-center gap-1.5 group-hover:text-panel/70" title={models.map((m) => MODELS[m].name).join(' + ') || undefined}>
        <Icon size={13} aria-hidden="true" />
        {hasEducationEditor(tool.id) ? 'Editor manual · chat opcional' :
          hasPlanner(tool.id) ? 'Cálculo local · chat opcional' : <>{name} · {tool.kind === 'chat' ? 'modelo de lenguaje' : models.length ? `${size < 1 ? '<1' : size.toFixed(0)} MB` : 'sin descarga'}</>}
      </p>
    </a>
  )
}

function Featured({ tool, hint, onOpen }: { tool: Extract<Tool, { kind: 'vision' }>; hint: string; onOpen: (event: MouseEvent<HTMLAnchorElement>) => void }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const { sample } = tool
    if (typeof sample === 'string') void sampleUrl(sample).then(setUrl)
    else setUrl(PHOTO_SAMPLES[sample[0]].url())
  }, [tool])
  const media = 'h-24 w-full object-cover sm:h-32 short:h-24'
  return (
    <a href={`#/t/${tool.id}`} onClick={onOpen} className="group min-w-0 bg-screen text-panel">
      {tool.sample === 'trafico'
        ? <video src={url ? `${url}#t=2` : undefined} muted playsInline preload="metadata" aria-hidden="true" className={media} />
        : <img src={url || undefined} alt="" className={`${media} ${tool.sample === 'documento' ? 'object-top' : ''}`} />}
      <span className="flex items-center justify-between gap-2 border-t-2 border-signal px-3 py-2 text-sm">
        {hint}
        <ArrowRight size={16} aria-hidden="true" className="shrink-0 transition-transform group-hover:translate-x-1" />
      </span>
    </a>
  )
}

export function App() {
  const hash = useHash()
  const [query, setQuery] = useState('')
  const [area, setArea] = useState<AreaFilter>('all')
  const [kind, setKind] = useState<KindFilter>('all')
  const [menuOpen, setMenuOpen] = useState(false)
  const results = useRef<HTMLHeadingElement>(null)
  const header = useRef<HTMLElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const menu = useRef<HTMLDialogElement>(null)
  const menuTrigger = useRef<HTMLButtonElement>(null)
  const closeMenu = useRef<HTMLButtonElement>(null)
  const previous = useRef<{ y: number; href: string; index: number } | null>(null)
  const toolTop = useRef<HTMLDivElement>(null)
  const shownTool = useRef<string | undefined>(undefined)
  const openedTool = useRef<string | undefined>(undefined)
  const revealOnReturn = useRef(false)
  const tool = TOOLS.find((t) => hash === `#/t/${t.id}`)
  shownTool.current ??= tool?.id ?? ''
  const matching = searchTools(query).filter((item) => kind === 'all' || item.kind === kind)
  const counts: Record<string, number> = { all: matching.length }
  for (const item of matching) counts[item.area] = (counts[item.area] ?? 0) + 1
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
    const navigated = shownTool.current !== (tool?.id ?? '')
    shownTool.current = tool?.id ?? ''
    if (tool) {
      openedTool.current = tool.id
      window.scrollTo({ top: 0, behavior: 'instant' })
      if (navigated) toolTop.current?.focus({ preventScroll: true })
      return
    }
    if (revealOnReturn.current) {
      revealOnReturn.current = false
      revealResults()
      return
    }
    const origin = previous.current
    previous.current = null
    if (origin) window.scrollTo({ top: origin.y, behavior: 'instant' })
    if (!navigated) return
    const links = document.querySelectorAll<HTMLAnchorElement>(`main a[href="${origin?.href ?? `#/t/${openedTool.current}`}"]`)
    const target = links[origin?.index ?? links.length - 1] ?? results.current
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
  }, [tool])

  function markTool(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const { hash: href } = event.currentTarget
    const index = [...document.querySelectorAll(`main a[href="${href}"]`)].indexOf(event.currentTarget)
    previous.current = { y: window.scrollY, href, index }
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

  const home = (
    <a href="#" onClick={(event) => { event.preventDefault(); setKind('all'); select('all') }} className="flex min-h-11 items-center gap-2.5">
      <Mark />
      <span className="leading-none">
        <span className="block font-semibold tracking-tight">ML Drift</span>
        <span className="label">Toolbox</span>
      </span>
    </a>
  )
  const toolArea = tool && AREAS.find((a) => a.id === tool.area)!
  const siblings = tool ? TOOLS.filter((t) => t.area === tool.area && t.id !== tool.id) : []

  return (
    <div className="mx-auto min-h-screen max-w-[101rem] border-line lg:grid lg:grid-cols-[264px_minmax(0,1fr)] min-[102rem]:border-x">
      <aside className="hidden border-r border-ink p-4 lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:overflow-auto">
        <div className="mb-5">{home}</div>
        <AreaNavigation area={area} counts={counts} select={select} />
        <p className="label mt-auto pt-6 leading-relaxed">Procesa en tu equipo.<br />Sin servidor.</p>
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
        className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-auto bg-paper p-4 text-ink"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 id="area-menu-title" className="text-lg font-semibold">Áreas del catálogo</h2>
          <button ref={closeMenu} type="button" className="grid size-11 cursor-pointer place-items-center" onClick={() => menu.current?.close()} aria-label="Cerrar menú de áreas"><X aria-hidden="true" /></button>
        </div>
        <AreaNavigation area={area} counts={counts} select={select} />
      </dialog>

      <main className="min-w-0">
        <header ref={header} className="sticky top-0 short:static z-20 flex flex-wrap items-center gap-x-2 gap-y-1 sm:flex-nowrap border-b border-ink bg-paper px-4 py-2 lg:px-8">
          <div className="mr-auto sm:mr-1 lg:hidden">{home}</div>
          <button ref={menuTrigger} type="button" className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 text-sm lg:hidden" onClick={showAreas} aria-haspopup="dialog" aria-controls="area-menu" aria-expanded={menuOpen}><Menu size={18} aria-hidden="true" /> Áreas</button>
          <div className="relative min-w-0 flex-1 max-sm:order-last max-sm:basis-full sm:max-w-md">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
            <input
              ref={search}
              type="search"
              aria-label="Buscar herramientas"
              className={`${inputClass} min-h-11 w-full pl-9 sm:min-h-10`}
              placeholder="¿Qué necesitas hacer?"
              value={query}
              onChange={(e) => updateQuery(e.target.value)}
            />
          </div>
          <div className="sm:ml-auto">
            <ModelCacheManager />
          </div>
        </header>

        <div className={`mx-auto max-w-7xl px-4 pb-4 sm:pt-4 lg:px-8 lg:pt-4 lg:pb-8 ${tool ? 'pt-0 short:pt-0' : 'pt-2 short:pt-2'}`}>
          {tool ? (
            <div ref={toolTop} tabIndex={-1} className="outline-none">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <a href="#" className="inline-flex min-h-11 min-w-11 items-center gap-1.5 text-sm text-muted hover:text-ink"><ArrowLeft size={14} aria-hidden="true" /> <span className="max-sm:sr-only">Volver al catálogo</span></a>
                {tool.kind !== 'chat' && <TelemetryBar />}
              </div>
              <div className="mb-3 border-b border-ink pb-2 sm:mb-4 sm:pb-3 short:mb-2 short:pb-1">
                <p className="label max-sm:hidden short:hidden"><span className="text-signal-ink">{areaNumber(tool.area)}</span> {toolArea!.name}</p>
                <h1 className="text-xl leading-tight font-semibold tracking-tight sm:mt-1 sm:text-3xl short:mt-0 short:text-xl">{tool.title}</h1>
                <p className="mt-1 max-w-2xl text-muted max-sm:hidden short:hidden">{tool.description}</p>
              </div>
              {tool.kind !== 'chat' && <FallbackNotice />}
              <ToolView key={tool.id} tool={tool} />
              <p className="mt-4 text-sm text-muted sm:hidden short:block">{tool.description}</p>
              {siblings.length > 0 && (
                <nav aria-label="Más herramientas de esta área" className="mt-12 border-t border-ink pt-3">
                  <h2 className="label mb-2">Más en {toolArea!.name}</h2>
                  <ul className="flex flex-wrap gap-2">
                    {siblings.map((t) => <li key={t.id}><a href={`#/t/${t.id}`} className="inline-flex min-h-10 items-center border border-line bg-panel px-3 py-1.5 text-sm hover:border-ink">{t.title}</a></li>)}
                  </ul>
                </nav>
              )}
            </div>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <div className="flex flex-wrap items-baseline gap-x-3">
                  <h1 ref={results} tabIndex={-1} className="scroll-mt-32 text-2xl font-semibold tracking-tight">{area === 'all' ? 'Catálogo' : activeArea.name}</h1>
                  <p aria-live="polite" aria-atomic="true" className="label">
                    {visible.length} {visible.length === 1 ? 'herramienta' : 'herramientas'}{area === 'all' && !hasQuery && kind === 'all' && ` en ${AREAS.length} áreas`}
                  </p>
                </div>
                <div role="group" aria-label="Tipo de entrada" className="flex flex-wrap gap-1">
                  {(['all', 'vision', 'audio', 'chat'] as const).map((k) => (
                    <Button key={k} variant={kind === k ? 'active' : 'ghost'} aria-pressed={kind === k} onClick={() => setKind(k)}>
                      {k === 'all' ? 'Todo' : KINDS[k].name}
                    </Button>
                  ))}
                </div>
              </div>
              {(hasQuery || area !== 'all') && (
                <div className="mb-4 flex flex-wrap gap-2">
                  {hasQuery && <Button onClick={() => { updateQuery(''); search.current?.focus({ preventScroll: true }) }}>Limpiar búsqueda</Button>}
                  {area !== 'all' && <Button onClick={() => select('all')}>Quitar filtro de área</Button>}
                </div>
              )}
              {area === 'all' && !hasQuery && kind === 'all' && (
                <div className="mb-8">
                  <h2 className="label mb-2">Empieza con un ejemplo</h2>
                  <div className="grid grid-cols-2 gap-3 xl:grid-cols-4 short:sm:grid-cols-4">
                    {FEATURED.map(({ id, hint }) => {
                      const featured = TOOLS.find((t) => t.id === id)
                      return featured?.kind === 'vision' ? <Featured key={id} tool={featured} hint={hint} onOpen={markTool} /> : null
                    })}
                  </div>
                </div>
              )}
              {AREAS.filter((a) => visible.some((t) => t.area === a.id)).map((a) => (
                <section key={a.id} className="mb-10">
                  <h2 className="flex items-baseline gap-3 border-b border-ink pb-2 text-lg font-semibold">
                    <span aria-hidden="true" className="font-mono text-sm text-signal-ink">{areaNumber(a.id)}</span> {a.name}
                  </h2>
                  <div className="grid border-l border-line sm:grid-cols-2 xl:grid-cols-3">
                    {visible.filter((t) => t.area === a.id).map((t) => <ToolRow key={t.id} tool={t} onOpen={markTool} />)}
                  </div>
                </section>
              ))}
              {!visible.length && (
                <div className="border border-line bg-panel p-5">
                  <p className="font-semibold">No encontramos herramientas {area === 'all' ? 'para tu búsqueda' : `en «${activeArea.name}» con esta búsqueda`}.</p>
                  <p className="mt-1 text-sm text-muted">
                    {area === 'all' ? 'Prueba con otra palabra o limpia la búsqueda.' : 'Prueba con otra palabra o quita el filtro para buscar en todas las áreas.'}
                    {kind !== 'all' && ' También puedes elegir «Todo» en el tipo de entrada.'}
                  </p>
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
  if (tool.kind === 'vision') return <VisionWorkspace toolId={tool.id} task={tool.task} sample={tool.sample} />
  if (tool.kind === 'audio') return <AudioWorkspace task={tool.task} diarize={tool.diarize} sample={tool.sample} examples={tool.examples} />
  return <ChatWorkspace system={tool.system} starters={tool.starters} translator={tool.translator} />
}
