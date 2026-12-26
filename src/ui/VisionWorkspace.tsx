import { Camera, Download, ImagePlus, Pause, Play, ScanSearch, Sparkles, Square } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'
import { nextFrame } from '../engines/runtime'
import { polygonArea } from '../lib/analysis'
import { distance, type Point } from '../lib/geometry'
import { context, makeCanvas } from '../lib/image'
import { COCO } from '../lib/labels'
import type { Sample, VisionTask } from '../tools/catalog'
import { createSession, depthAt, type Marks, type Result, type Session, type Settings } from './analyzers'
import { Button, Card, download, errorText, Field, inputClass, Stat } from './common'
import { sampleUrl } from './samples'

type Source = { kind: 'image' | 'video'; url: string } | { kind: 'camera'; stream: MediaStream }

const DEFAULT_THRESHOLD: Partial<Record<VisionTask['type'], number>> = { detect: 0.35, pose: 0.4, face: 0.6, exemplar: 0.6, prompt: 0.4 }

const sampleSource = async (sample: Sample): Promise<Source> => ({
  kind: sample === 'trafico' ? 'video' : 'image',
  url: await sampleUrl(sample),
})

export function VisionWorkspace({ task, sample }: { task: VisionTask; sample: Sample }) {
  const [source, setSource] = useState<Source | null>(null)
  const [settings, setSettings] = useState<Settings>({
    threshold: DEFAULT_THRESHOLD[task.type] ?? 0.4,
    capacity: 5,
    pixelsPerMeter: 40,
    prompt: task.type === 'prompt' ? task.prompts[0].en : '',
    color: '#16a34a',
  })
  const [result, setResult] = useState<Result | null>(null)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [running, setRunning] = useState(false)
  const [ready, setReady] = useState(false)
  const [fps, setFps] = useState(8)
  const [size, setSize] = useState({ width: 16, height: 9 })
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const frameRef = useRef(makeCanvas(16, 9))
  const sessionRef = useRef<Session | null>(null)
  const marksRef = useRef<Marks>({ line: [{ x: 0, y: 0 }, { x: 0, y: 0 }], zone: [{ x: 0, y: 0 }, { x: 0, y: 0 }], exemplar: null })
  const settingsRef = useRef(settings)
  const runRef = useRef(0)
  const dragRef = useRef<Point | null>(null)
  const [points, setPoints] = useState<Point[]>([])
  const [reference, setReference] = useState<Point[]>([])
  const [referenceMeters, setReferenceMeters] = useState(0.24)
  const [mode, setMode] = useState<'reference' | 'distance' | 'area'>('reference')
  const [unitPrice, setUnitPrice] = useState(1200)
  const [perSquareMeter, setPerSquareMeter] = useState(55)
  settingsRef.current = settings

  const stop = useCallback(() => {
    runRef.current++
    videoRef.current?.pause()
    setRunning(false)
    setStatus('')
  }, [])

  const show = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.width = frameRef.current.width
    canvas.height = frameRef.current.height
    context(canvas).drawImage(frameRef.current, 0, 0)
  }, [])

  const grab = useCallback((media: HTMLImageElement | HTMLVideoElement) => {
    const width = 'videoWidth' in media ? media.videoWidth : media.naturalWidth
    const height = 'videoHeight' in media ? media.videoHeight : media.naturalHeight
    const scale = Math.min(1, 1280 / Math.max(width, height))
    const frame = frameRef.current
    if (frame.width !== Math.round(width * scale) || frame.height !== Math.round(height * scale)) {
      frame.width = Math.round(width * scale)
      frame.height = Math.round(height * scale)
      const { width: w, height: h } = frame
      marksRef.current = {
        line: [{ x: w * 0.03, y: h * 0.68 }, { x: w * 0.97, y: h * 0.68 }],
        zone: [{ x: w * 0.25, y: h * 0.35 }, { x: w * 0.75, y: h * 0.98 }],
        exemplar: null,
      }
      setSize({ width: w, height: h })
    }
    context(frame).drawImage(media, 0, 0, frame.width, frame.height)
  }, [])

  const open = useCallback((next: Source) => {
    stop()
    setReady(false)
    sessionRef.current = null
    frameRef.current.width = 1
    setResult(null)
    setError('')
    setPoints([])
    setReference([])
    setMode('reference')
    setSource(next)
  }, [stop])

  useEffect(() => {
    let alive = true
    sampleSource(sample).then((s) => alive && open(s), (e) => setError(errorText(e)))
    return () => {
      alive = false
    }
  }, [sample, open])

  useEffect(() => () => void runRef.current++, [])

  useEffect(() => {
    if (!source) return
    if (source.kind === 'image') {
      const image = new Image()
      image.onload = () => {
        grab(image)
        show()
        setReady(true)
      }
      image.onerror = () => setError('No se pudo abrir la imagen.')
      image.src = source.url
      return () => {
        image.onload = null
        image.onerror = null
      }
    }
    const video = videoRef.current!
    let preview = 0
    let firstFrame: number | undefined
    let active = true
    video.onerror = () => setError('No se pudo abrir el video.')
    video.onloadeddata = () => {
      firstFrame = video.requestVideoFrameCallback(() => {
        if (source.kind === 'video') video.pause()
        grab(video)
        show()
        setReady(true)
      })
      void video.play().catch(() => {
        if (active) setError('No se pudo mostrar el video.')
      })
    }
    if (source.kind === 'camera') {
      video.srcObject = source.stream
    } else {
      video.srcObject = null
      video.src = source.url
      video.load()
    }
    if (source.kind === 'camera') {
      const id = runRef.current
      const tick = () => {
        if (runRef.current === id && video.videoWidth) {
          grab(video)
          show()
        }
        preview = requestAnimationFrame(tick)
      }
      preview = requestAnimationFrame(tick)
    }
    return () => {
      active = false
      video.onloadeddata = null
      video.onerror = null
      if (firstFrame !== undefined) video.cancelVideoFrameCallback(firstFrame)
      video.pause()
      cancelAnimationFrame(preview)
      if (source.kind === 'camera') source.stream.getTracks().forEach((t) => t.stop())
    }
  }, [source, grab, show])

  async function analyzeFrame(session: Session, id: number, time: number) {
    const frame = makeCanvas(frameRef.current.width, frameRef.current.height)
    context(frame).drawImage(frameRef.current, 0, 0)
    const out = makeCanvas(frame.width, frame.height)
    context(out).drawImage(frame, 0, 0)
    const next = await session.analyze(frame, context(out), {
      time,
      settings: settingsRef.current,
      marks: marksRef.current,
      onStatus: setStatus,
    })
    // The run was stopped or the source changed while the model was busy.
    if (runRef.current !== id) return
    const canvas = canvasRef.current!
    canvas.width = out.width
    canvas.height = out.height
    context(canvas).drawImage(out, 0, 0)
    setResult(next)
  }

  async function run() {
    if (!source || !ready) return
    stop()
    const id = ++runRef.current
    setError('')
    setRunning(true)
    try {
      let session = sessionRef.current
      if (!session || source.kind === 'image') {
        setStatus('Cargando modelo (la primera vez se descarga)…')
        session = await createSession(task, source.kind !== 'image')
      }
      if (runRef.current !== id) return
      sessionRef.current = session
      setStatus('Analizando…')
      await nextFrame()
      if (source.kind === 'image') await analyzeFrame(session, id, 0)
      else if (source.kind === 'camera') {
        while (runRef.current === id) {
          grab(videoRef.current!)
          await analyzeFrame(session, id, performance.now() / 1000)
          await new Promise(requestAnimationFrame)
        }
      } else {
        const video = videoRef.current!
        video.pause()
        const step = 1 / fps
        let time = video.currentTime >= video.duration - step ? 0 : video.currentTime
        if (time === 0) sessionRef.current = session = await createSession(task, true)
        while (runRef.current === id && time < video.duration) {
          await seek(video, time)
          if (runRef.current !== id) break
          grab(video)
          await analyzeFrame(session, id, time)
          setStatus(`Analizando video: ${time.toFixed(1)} s de ${video.duration.toFixed(1)} s`)
          await nextFrame()
          time += step
        }
      }
    } catch (e) {
      console.error(e)
      if (runRef.current === id) setError(errorText(e))
    } finally {
      if (runRef.current === id) {
        setRunning(false)
        setStatus('')
      }
    }
  }

  async function startCamera() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } })
      open({ kind: 'camera', stream })
    } catch (e) {
      setError(`No se pudo abrir la cámara: ${errorText(e)}`)
    }
  }

  function snapshot() {
    const url = frameRef.current.toDataURL('image/jpeg', 0.92)
    open({ kind: 'image', url })
  }

  const toImage = (e: PointerEvent<HTMLCanvasElement>): Point => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: ((e.clientX - r.left) / r.width) * e.currentTarget.width, y: ((e.clientY - r.top) / r.height) * e.currentTarget.height }
  }

  const needsDrag = task.type === 'exemplar' || (task.type === 'detect' && (task.line || task.zone === 'inside'))

  function onPointerDown(e: PointerEvent<HTMLCanvasElement>) {
    const p = toImage(e)
    if (needsDrag) {
      dragRef.current = p
      e.currentTarget.setPointerCapture(e.pointerId)
    } else if (task.type === 'measure') {
      if (mode === 'reference') setReference((r) => (r.length >= 2 ? [p] : [...r, p]))
      else setPoints((all) => (mode === 'distance' && all.length >= 2 ? [p] : [...all, p]))
    } else if (task.type === 'depth' && sessionRef.current?.depth) {
      const value = depthAt(sessionRef.current.depth, p.x / e.currentTarget.width, p.y / e.currentTarget.height)
      const ctx = context(e.currentTarget)
      const unit = e.currentTarget.width / 640
      ctx.font = `700 ${14 * unit}px system-ui`
      ctx.fillStyle = '#fff'
      ctx.fillText(`● cercanía ${(value * 100).toFixed(0)}%`, p.x - 5 * unit, p.y + 5 * unit)
    }
  }

  function onPointerUp(e: PointerEvent<HTMLCanvasElement>) {
    const start = dragRef.current
    dragRef.current = null
    if (!start) return
    const end = toImage(e)
    if (distance(start, end) < 8) return
    const box: [Point, Point] = [
      { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y) },
      { x: Math.max(start.x, end.x), y: Math.max(start.y, end.y) },
    ]
    if (task.type === 'exemplar') marksRef.current.exemplar = box
    else if (task.type === 'detect' && task.line) marksRef.current.line = [start, end]
    else marksRef.current.zone = box
    show()
    const ctx = context(canvasRef.current!)
    ctx.strokeStyle = '#fbbf24'
    ctx.lineWidth = Math.max(2, ctx.canvas.width / 320)
    ctx.beginPath()
    if (task.type === 'detect' && task.line) {
      ctx.moveTo(start.x, start.y)
      ctx.lineTo(end.x, end.y)
    } else ctx.rect(box[0].x, box[0].y, box[1].x - box[0].x, box[1].y - box[0].y)
    ctx.stroke()
    if (!running) void run()
  }

  const scale = reference.length === 2 ? distance(reference[0], reference[1]) / referenceMeters : 0

  useEffect(() => {
    if (task.type !== 'measure' || !reference.length) return
    show()
    const ctx = context(canvasRef.current!)
    const unit = Math.max(1, ctx.canvas.width / 640)
    const path = (list: Point[], color: string, close: boolean) => {
      ctx.strokeStyle = ctx.fillStyle = color
      ctx.lineWidth = 2.5 * unit
      ctx.beginPath()
      list.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)))
      if (close) ctx.closePath()
      ctx.stroke()
      list.forEach((p) => ctx.fillRect(p.x - 3 * unit, p.y - 3 * unit, 6 * unit, 6 * unit))
    }
    path(reference, '#fbbf24', false)
    path(points, '#22d3ee', mode === 'area' && points.length > 2)
  }, [reference, points, mode, task.type, show])

  const count = result?.stats[0]?.value

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-3">
        {task.type === 'exemplar' && <p className="text-sm text-slate-300">Arrastra un rectángulo alrededor de un solo objeto en la imagen; luego pulsa «Analizar» para contar los similares.</p>}
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => void sampleSource(sample).then(open)}>
            <Sparkles size={16} /> Ejemplo
          </Button>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-slate-800/70 px-3.5 py-2 text-sm ring-1 ring-inset ring-slate-700 hover:bg-slate-700">
            <ImagePlus size={16} /> Subir foto o video
            <input
              type="file"
              accept="image/*,video/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) open({ kind: file.type.startsWith('video') ? 'video' : 'image', url: URL.createObjectURL(file) })
                e.target.value = ''
              }}
            />
          </label>
          <Button onClick={startCamera}>
            <Camera size={16} /> Cámara en vivo
          </Button>
          {source?.kind === 'camera' && <Button onClick={snapshot} disabled={!ready}>Tomar foto</Button>}
          <div className="ml-auto flex gap-2">
            {running ? (
              <Button variant="primary" onClick={stop}>
                {source?.kind === 'image' ? <Square size={16} /> : <Pause size={16} />} Detener
              </Button>
            ) : (
              <Button variant="primary" onClick={run} disabled={!ready}>
                {source?.kind === 'image' ? <ScanSearch size={16} /> : <Play size={16} />} Analizar
              </Button>
            )}
          </div>
        </div>
        <div className="relative flex justify-center overflow-hidden rounded-2xl border border-slate-800 bg-black/60">
          <canvas
            ref={canvasRef}
            width={16}
            height={9}
            onPointerDown={onPointerDown}
            onPointerUp={onPointerUp}
            className="max-h-[68vh] w-full touch-none object-contain"
            style={{ aspectRatio: `${size.width}/${size.height}`, maxWidth: `calc(68vh * ${size.width / size.height})`, cursor: needsDrag || task.type === 'measure' || task.type === 'depth' ? 'crosshair' : 'default' }}
          />
          <video ref={videoRef} muted playsInline className="hidden" />
          {status && <div className="absolute bottom-3 left-3 rounded-lg bg-slate-950/85 px-3 py-1.5 text-xs text-cyan-200">{status}</div>}
        </div>
        {error && <p className="rounded-xl bg-rose-500/15 p-3 text-sm text-rose-200">{error}</p>}
      </div>

      <div className="space-y-3">
        {task.type === 'prompt' && (
          <Card title="¿Qué quieres encontrar?">
            <div className="mb-3 flex flex-wrap gap-2">
              {task.prompts.map((p) => (
                <Button key={p.en} variant={settings.prompt === p.en ? 'active' : 'ghost'} onClick={() => setSettings({ ...settings, prompt: p.en })}>
                  {p.label}
                </Button>
              ))}
            </div>
            <input className={`${inputClass} w-full`} value={settings.prompt} onChange={(e) => setSettings({ ...settings, prompt: e.target.value })} placeholder="Descripción en inglés, p. ej. a red cup" />
            <p className="mt-2 text-xs text-slate-500">El modelo (CLIPSeg) entiende descripciones en inglés.</p>
          </Card>
        )}

        {task.type === 'measure' && (
          <Card title="Medición">
            <div className="space-y-3">
              <div className="flex gap-2">
                {(['reference', 'distance', 'area'] as const).map((m) => (
                  <Button key={m} variant={mode === m ? 'active' : 'ghost'} onClick={() => { setMode(m); setPoints([]) }}>
                    {{ reference: '1. Referencia', distance: 'Distancia', area: 'Área' }[m]}
                  </Button>
                ))}
              </div>
              <Field label="Largo real de la referencia (m)">
                <input type="number" step="0.01" min="0.001" className={`${inputClass} w-24`} value={referenceMeters} onChange={(e) => setReferenceMeters(Number(e.target.value))} />
              </Field>
              <p className="text-xs text-slate-500">Marca 2 puntos sobre algo de tamaño conocido (un ladrillo mide ~0,24 m) y luego mide en el mismo plano.</p>
              <div className="grid grid-cols-2 gap-2">
                <Stat label="distancia" value={scale && mode === 'distance' && points.length === 2 ? `${(distance(points[0], points[1]) / scale).toFixed(2)} m` : '—'} />
                <Stat label="área" value={scale && mode === 'area' && points.length > 2 ? `${(polygonArea(points) / scale ** 2).toFixed(2)} m²` : '—'} />
              </div>
            </div>
          </Card>
        )}

        {result && result.stats.length > 0 && (
          <Card title="Resultados">
            <div className="grid grid-cols-2 gap-2">
              {result.stats.map((s) => (
                <Stat key={s.label} {...s} />
              ))}
            </div>
          </Card>
        )}

        {task.type === 'exemplar' && (
          <Card title="Cálculo rápido">
            <div className="space-y-2">
              <Field label="Precio por unidad">
                <input type="number" className={`${inputClass} w-28`} value={unitPrice} onChange={(e) => setUnitPrice(Number(e.target.value))} />
              </Field>
              {task.unit === 'ladrillos' && (
                <Field label="Unidades por m²">
                  <input type="number" className={`${inputClass} w-28`} value={perSquareMeter} onChange={(e) => setPerSquareMeter(Number(e.target.value))} />
                </Field>
              )}
              {typeof count === 'number' && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <Stat label="costo estimado" value={(count * unitPrice).toLocaleString('es')} />
                  {task.unit === 'ladrillos' && <Stat label="m² equivalentes" value={perSquareMeter > 0 ? (count / perSquareMeter).toFixed(2) : '—'} />}
                </div>
              )}
            </div>
          </Card>
        )}

        {task.type !== 'measure' && (
          <Card title="Ajustes">
            <div className="space-y-3">
              {task.type in DEFAULT_THRESHOLD && (
                <Field label={`${task.type === 'exemplar' ? 'Parecido mínimo' : 'Confianza mínima'} ${(settings.threshold * 100).toFixed(0)}%`}>
                  <input type="range" min="0.1" max="0.9" step="0.05" value={settings.threshold} onChange={(e) => setSettings({ ...settings, threshold: Number(e.target.value) })} />
                </Field>
              )}
              {task.type === 'detect' && task.zone === 'capacity' && (
                <Field label="Aforo máximo">
                  <input type="number" min="1" className={`${inputClass} w-24`} value={settings.capacity} onChange={(e) => setSettings({ ...settings, capacity: Number(e.target.value) })} />
                </Field>
              )}
              {task.type === 'detect' && task.line && (
                <>
                  <Field label="Píxeles por metro">
                    <input type="number" min="1" className={`${inputClass} w-24`} value={settings.pixelsPerMeter} onChange={(e) => setSettings({ ...settings, pixelsPerMeter: Number(e.target.value) })} />
                  </Field>
                  <p className="text-xs text-slate-500">Arrastra sobre la imagen para mover la línea de conteo. La velocidad solo es fiable con cámara fija y esta escala calibrada a la distancia de los vehículos.</p>
                </>
              )}
              {task.type === 'detect' && task.zone === 'inside' && <p className="text-xs text-slate-500">Arrastra sobre la imagen para dibujar la zona.</p>}
              {task.type === 'people-mask' && task.effect === 'replace' && (
                <Field label="Color de fondo">
                  <input type="color" value={settings.color} onChange={(e) => setSettings({ ...settings, color: e.target.value })} />
                </Field>
              )}
              {source?.kind === 'video' && (
                <Field label="Fotogramas analizados por segundo">
                  <select className={inputClass} value={fps} onChange={(e) => setFps(Number(e.target.value))}>
                    {[2, 5, 8, 12, 15].map((v) => <option key={v}>{v}</option>)}
                  </select>
                </Field>
              )}
            </div>
          </Card>
        )}

        {result && (result.items.length > 0 || result.text !== undefined) && (
          <Card title="Detalle">
            <ul className="space-y-1 text-sm text-slate-300">
              {result.items.map((item, i) => <li key={i}>{item}</li>)}
            </ul>
            {result.text !== undefined && (
              <>
                <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-950 p-3 text-xs text-slate-200">{result.text || 'No se encontró texto.'}</pre>
                <Button className="mt-2" onClick={() => download('texto.txt', result.text!)}>
                  <Download size={14} /> Descargar texto
                </Button>
              </>
            )}
          </Card>
        )}

        {task.type === 'detect' && task.line && sessionRef.current && sessionRef.current.events.length > 0 && !running && (
          <Button
            onClick={() =>
              download(
                'conteo.csv',
                ['tiempo_s,clase,sentido,velocidad_kmh', ...sessionRef.current!.events.map((e) => `${e.time.toFixed(2)},${COCO[e.classId]},${e.direction},${e.speedKmh?.toFixed(1) ?? ''}`)].join('\n'),
                'text/csv',
              )
            }
          >
            <Download size={14} /> Exportar CSV
          </Button>
        )}
      </div>
    </div>
  )
}

function seek(video: HTMLVideoElement, time: number) {
  return new Promise<void>((resolve) => {
    if (Math.abs(video.currentTime - time) < 0.001) return resolve()
    video.onseeked = () => resolve()
    video.currentTime = time
  })
}
