import { Camera, Download, ImagePlus, Pause, Play, ScanSearch, Sparkles, Square } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'
import { PROMPT_REQUIRED } from '../engines/clipseg'
import { nextFrame } from '../engines/runtime'
import { isValidCapacity, isValidReferenceLength, isValidUnitPrice, isValidUnitsPerSquareMeter, measurementScale, polygonArea } from '../lib/analysis'
import { clampPoint, distance, isSelfIntersecting, type Point } from '../lib/geometry'
import { context, makeCanvas } from '../lib/image'
import { COCO } from '../lib/labels'
import type { Sample, VisionTask } from '../tools/catalog'
import { createSession, depthAt, drawCanvasLabel, drawCountingLine, type Marks, type Result, type Session, type Settings } from './analyzers'
import { Button, Card, download, errorText, Field, fileLabelFocus, inputClass, Stat } from './common'
import { sampleUrl, visionExamples, type VisionExample } from './samples'

type Source = { kind: 'image' | 'video'; url: string; example?: VisionExample } | { kind: 'camera'; stream: MediaStream }
type RunProgress = {
  state: 'running' | 'complete' | 'stopped'
  time: number
  duration: number | null
  pixelsPerMeter: number
}

const DEFAULT_THRESHOLD: Partial<Record<VisionTask['type'], number>> = { detect: 0.35, pose: 0.4, face: 0.6, exemplar: 0.6, prompt: 0.4 }
const EMPTY_SIZE = { width: 16, height: 9 }
const capacityError = 'El aforo máximo debe ser un número entero de al menos 1.'
const numberValue = (value: number) => Number.isNaN(value) ? '' : value

const defaultMarks = (w: number, h: number): Marks => ({
  line: [{ x: w * 0.03, y: h * 0.68 }, { x: w * 0.97, y: h * 0.68 }],
  zone: [{ x: w * 0.25, y: h * 0.35 }, { x: w * 0.75, y: h * 0.98 }],
  exemplar: null,
})

export function VisionWorkspace({ toolId, task, sample }: { toolId: string; task: VisionTask; sample: Sample }) {
  const [source, setSource] = useState<Source | null>(null)
  const sourceRef = useRef<Source | null>(null)
  const sourceRequest = useRef(0)
  const [ready, setReady] = useState(false)
  const readyRef = useRef(false)
  const [settings, setSettings] = useState<Settings>({
    threshold: DEFAULT_THRESHOLD[task.type] ?? 0.4,
    capacity: 5,
    pixelsPerMeter: 0,
    prompt: task.type === 'prompt' ? task.prompts[0].en : '',
    color: '#16a34a',
  })
  const [result, setResult] = useState<Result | null>(null)
  const [status, setStatus] = useState('')
  const [stoppedWhileLoading, setStoppedWhileLoading] = useState(false)
  const [error, setError] = useState('')
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<RunProgress | null>(null)
  const [needsReanalysis, setNeedsReanalysis] = useState(false)
  const [videoDuration, setVideoDuration] = useState<number | null>(null)
  const [videoTime, setVideoTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [fps, setFps] = useState(8)
  const [size, setSize] = useState(EMPTY_SIZE)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const frameRef = useRef<HTMLCanvasElement>(null!)
  if (!frameRef.current) frameRef.current = makeCanvas(16, 9)
  const sessionRef = useRef<Session | null>(null)
  const reportedEventsRef = useRef(0)
  const marksRef = useRef(defaultMarks(0, 0))
  const settingsRef = useRef(settings)
  const runRef = useRef<AbortController | null>(null)
  const loadingRun = useRef<AbortController | null>(null)
  const previewRef = useRef(true)
  const dragRef = useRef<Point | null>(null)
  const [points, setPoints] = useState<Point[]>([])
  const [reference, setReference] = useState<Point[]>([])
  const [referenceMeters, setReferenceMeters] = useState(0.24)
  const [mode, setMode] = useState<'reference' | 'distance' | 'area'>('reference')
  const [unitPrice, setUnitPrice] = useState(1200)
  const [perSquareMeter, setPerSquareMeter] = useState(55)
  const countLine = task.type === 'detect' && !!task.line
  const examples = visionExamples(toolId)
  const activeExample = source?.kind === 'video' || source?.kind === 'image' ? source.example : undefined
  settingsRef.current = settings

  const stop = useCallback((keepCameraPreview = sourceRef.current?.kind === 'camera') => {
    runRef.current?.abort()
    runRef.current = null
    if (keepCameraPreview) previewRef.current = true
    else videoRef.current?.pause()
    setRunning(false)
    setStatus('')
    setStoppedWhileLoading(false)
    setProgress((p) => p?.state === 'running' ? { ...p, state: 'stopped' } : p)
  }, [])

  function stopAnalysis() {
    const stillLoading = loadingRun.current !== null && loadingRun.current === runRef.current
    stop()
    setStoppedWhileLoading(stillLoading)
  }

  const show = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.width = frameRef.current.width
    canvas.height = frameRef.current.height
    const ctx = context(canvas)
    ctx.drawImage(frameRef.current, 0, 0)
    if (countLine && readyRef.current) drawCountingLine(ctx, marksRef.current.line)
  }, [countLine])

  const grab = useCallback((media: HTMLImageElement | HTMLVideoElement) => {
    const width = 'videoWidth' in media ? media.videoWidth : media.naturalWidth
    const height = 'videoHeight' in media ? media.videoHeight : media.naturalHeight
    if (!width || !height) return false
    const scale = Math.min(1, 1280 / Math.max(width, height))
    const frame = frameRef.current
    const w = Math.max(1, Math.round(width * scale))
    const h = Math.max(1, Math.round(height * scale))
    if (!readyRef.current || frame.width !== w || frame.height !== h) {
      frame.width = w
      frame.height = h
      marksRef.current = defaultMarks(w, h)
      const source = sourceRef.current
      const line = source && source.kind !== 'camera' ? source.example?.defaultLine : undefined
      if (line) {
        const [x1, y1, x2, y2] = line
        marksRef.current.line = [{ x: x1 * w, y: y1 * h }, { x: x2 * w, y: y2 * h }]
      }
      setSize({ width: w, height: h })
    }
    context(frame).drawImage(media, 0, 0, frame.width, frame.height)
    return true
  }, [])

  const clearAnalysis = useCallback(() => {
    sessionRef.current = null
    reportedEventsRef.current = 0
    setResult(null)
    setProgress(null)
  }, [])

  const clearFrame = useCallback(() => {
    stop(false)
    clearAnalysis()
    setNeedsReanalysis(false)
    readyRef.current = false
    setReady(false)
    previewRef.current = true
    frameRef.current.width = EMPTY_SIZE.width
    frameRef.current.height = EMPTY_SIZE.height
    setSize(EMPTY_SIZE)
    marksRef.current = defaultMarks(0, 0)
    dragRef.current = null
    setVideoDuration(null)
    setVideoTime(0)
    setPlaying(false)
    setPoints([])
    setReference([])
    setMode('reference')
    show()
  }, [clearAnalysis, show, stop])

  const open = useCallback((next: Source | null) => {
    sourceRequest.current++
    clearFrame()
    const previous = sourceRef.current
    if (previous?.kind === 'camera') previous.stream.getTracks().forEach((track) => track.stop())
    setError('')
    sourceRef.current = next
    setSource(next)
    const pixelsPerMeter = next && next.kind !== 'camera' ? next.example?.scalePxPerM ?? 0 : 0
    setSettings((current) => ({ ...current, pixelsPerMeter }))
  }, [clearFrame])

  const openExample = useCallback(async (example?: VisionExample) => {
    const request = ++sourceRequest.current
    try {
      const next: Source = example ? { kind: example.kind, url: example.url, example } : { kind: 'image', url: await sampleUrl(sample) }
      if (sourceRequest.current === request) open(next)
    } catch (e) {
      if (sourceRequest.current === request) setError(errorText(e))
    }
  }, [sample, open])

  useEffect(() => {
    void openExample(visionExamples(toolId)[0])
    return () => { sourceRequest.current++ }
  }, [toolId, openExample])

  useEffect(() => () => {
    runRef.current?.abort()
    loadingRun.current = null
  }, [])

  useEffect(() => {
    if (!source) return
    let active = true
    const current = () => active && sourceRef.current === source
    const loaded = (media: HTMLImageElement | HTMLVideoElement) => {
      if (!current() || !grab(media)) return false
      readyRef.current = true
      setReady(true)
      show()
      return true
    }
    const failed = (message: string) => {
      if (!current()) return
      clearFrame()
      setError(message)
    }
    if (source.kind === 'image') {
      const image = new Image()
      image.onload = () => loaded(image)
      image.onerror = () => failed('No se pudo abrir la imagen. Prueba con otro archivo.')
      image.src = source.url
      return () => {
        active = false
        image.onload = image.onerror = null
        if (source.url.startsWith('blob:')) URL.revokeObjectURL(source.url)
      }
    }
    const video = videoRef.current!
    const listeners = new AbortController()
    const { signal } = listeners
    const renderPreview = () => {
      if (!previewRef.current || runRef.current || video.readyState < 2 || video.error) return
      if (loaded(video) && source.kind === 'video') setVideoTime(video.currentTime)
    }
    const updateDuration = () => {
      setVideoDuration(source.kind === 'video' && !video.error && video.readyState >= 1 && validDuration(video.duration) ? video.duration : null)
    }
    const mediaError = () => {
      failed(videoError(video).message)
    }
    video.addEventListener('loadedmetadata', updateDuration, { signal })
    video.addEventListener('durationchange', updateDuration, { signal })
    video.addEventListener('loadeddata', renderPreview, { signal })
    video.addEventListener('seeked', renderPreview, { signal })
    video.addEventListener('timeupdate', renderPreview, { signal })
    video.addEventListener('play', () => setPlaying(true), { signal })
    video.addEventListener('pause', () => setPlaying(false), { signal })
    video.addEventListener('ended', () => setPlaying(false), { signal })
    video.addEventListener('error', mediaError, { signal })
    let preview: number | undefined
    if ('requestVideoFrameCallback' in video) {
      const paintFrame = () => {
        renderPreview()
        preview = video.requestVideoFrameCallback(paintFrame)
      }
      preview = video.requestVideoFrameCallback(paintFrame)
    }
    if (source.kind === 'camera') {
      video.srcObject = source.stream
      void video.play().catch((e) => {
        if (!signal.aborted) failed(`No se pudo reproducir la cámara: ${errorText(e)}`)
      })
    } else {
      video.src = source.url
    }
    return () => {
      active = false
      listeners.abort()
      if (preview !== undefined) video.cancelVideoFrameCallback(preview)
      video.pause()
      if (source.kind === 'camera') {
        video.srcObject = null
        if (sourceRef.current === source) source.stream.getTracks().forEach((t) => t.stop())
      } else {
        video.removeAttribute('src')
        video.load()
        if (source.url.startsWith('blob:')) URL.revokeObjectURL(source.url)
      }
    }
  }, [source, clearFrame, grab, show])

  async function analyzeFrame(session: Session, signal: AbortSignal, time: number, runSettings: Settings) {
    const frame = makeCanvas(frameRef.current.width, frameRef.current.height)
    context(frame).drawImage(frameRef.current, 0, 0)
    const out = makeCanvas(frame.width, frame.height)
    context(out).drawImage(frame, 0, 0)
    const next = await session.analyze(frame, context(out), {
      time,
      settings: countLine ? runSettings : settingsRef.current,
      marks: marksRef.current,
      onStatus: (text) => { if (!signal.aborted) setStatus(text) },
    })
    if (signal.aborted) return
    const canvas = canvasRef.current!
    canvas.width = out.width
    canvas.height = out.height
    context(canvas).drawImage(out, 0, 0)
    reportedEventsRef.current = session.events.length
    setResult(next)
  }

  async function run() {
    if (!source || !readyRef.current || runRef.current || task.type === 'measure') return
    if (task.type === 'prompt' && !settingsRef.current.prompt.trim()) return
    if (task.type === 'detect' && task.zone === 'capacity' && !isValidCapacity(settingsRef.current.capacity)) return
    const video = videoRef.current!
    const duration = source.kind === 'video' ? videoDuration : null
    if (source.kind === 'video' && (duration === null || video.error)) return
    const controller = new AbortController()
    const { signal } = controller
    runRef.current = controller
    previewRef.current = false
    if (source.kind !== 'camera') {
      video.pause()
      setPlaying(false)
    }
    setError('')
    setStoppedWhileLoading(false)
    setNeedsReanalysis(false)
    setRunning(true)
    const runSettings = settingsRef.current
    if (source.kind === 'video' || countLine) {
      clearAnalysis()
      setProgress({ state: 'running', time: 0, duration, pixelsPerMeter: runSettings.pixelsPerMeter })
    }
    let complete = false
    try {
      if (source.kind === 'camera') await video.play()
      if (signal.aborted) return
      let session = sessionRef.current
      if (!session || source.kind === 'image') {
        loadingRun.current = controller
        setStatus('Preparando el modelo… Si no está en caché, se descargará.')
        try {
          session = await createSession(task, source.kind !== 'image')
        } finally {
          if (loadingRun.current === controller) {
            loadingRun.current = null
            setStoppedWhileLoading(false)
          }
        }
      }
      if (signal.aborted) return
      sessionRef.current = session
      setStatus('Analizando…')
      await nextFrame()
      if (signal.aborted) return
      if (source.kind === 'image') await analyzeFrame(session, signal, 0, runSettings)
      else if (source.kind === 'camera') {
        while (!signal.aborted) {
          grab(video)
          await analyzeFrame(session, signal, performance.now() / 1000, runSettings)
          await new Promise(requestAnimationFrame)
        }
      } else if (duration !== null) {
        for (let frame = 0; frame / fps < duration && !signal.aborted; frame++) {
          const time = frame / fps
          await seek(video, time, signal)
          if (signal.aborted) return
          grab(video)
          await analyzeFrame(session, signal, time, runSettings)
          if (signal.aborted) return
          setVideoTime(time)
          setProgress((p) => p && { ...p, time })
          setStatus('')
          await nextFrame()
        }
      }
      complete = !signal.aborted
    } catch (e) {
      if (!signal.aborted) setError(errorText(e))
    } finally {
      if (runRef.current === controller && !signal.aborted) {
        runRef.current = null
        if (source.kind === 'camera') previewRef.current = true
        setRunning(false)
        setStatus('')
        setProgress((p) => p && { ...p, state: complete ? 'complete' : 'stopped', time: complete ? p.duration ?? p.time : p.time })
      }
    }
  }

  async function togglePlayback() {
    const video = videoRef.current
    if (!video || videoDuration === null || runRef.current) return
    previewRef.current = true
    if (!video.paused) video.pause()
    else {
      try {
        await video.play()
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return
        if (video.error) setError(videoError(video).message)
        else setError(`No se pudo reproducir el video: ${errorText(e)}`)
      }
    }
  }

  function scrub(time: number) {
    const video = videoRef.current
    if (!video || videoDuration === null || runRef.current) return
    previewRef.current = true
    setVideoTime(time)
    video.currentTime = time
  }

  async function startCamera() {
    const request = ++sourceRequest.current
    setError('')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } })
      if (sourceRequest.current !== request) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      open({ kind: 'camera', stream })
    } catch (e) {
      if (sourceRequest.current === request) setError(cameraErrorMessage(e))
    }
  }

  function snapshot() {
    if (!readyRef.current) return
    const url = frameRef.current.toDataURL('image/jpeg', 0.92)
    open({ kind: 'image', url })
  }

  const toImage = (e: PointerEvent<HTMLCanvasElement>): Point => {
    const r = e.currentTarget.getBoundingClientRect()
    const { width, height } = e.currentTarget
    return clampPoint({ x: ((e.clientX - r.left) / r.width) * width, y: ((e.clientY - r.top) / r.height) * height }, width, height)
  }

  const needsDrag = task.type === 'exemplar' || (task.type === 'detect' && (task.line || task.zone === 'inside'))

  function invalidateTrafficAnalysis() {
    if (!progress && !result) return
    clearAnalysis()
    setStoppedWhileLoading(false)
    setNeedsReanalysis(true)
    show()
  }

  function onPointerDown(e: PointerEvent<HTMLCanvasElement>) {
    if (!readyRef.current || (countLine && runRef.current)) return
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
      const unit = Math.max(1, e.currentTarget.width / 640)
      ctx.fillStyle = '#fff'
      ctx.beginPath()
      ctx.arc(p.x, p.y, 2 * unit, 0, 2 * Math.PI)
      ctx.fill()
      drawCanvasLabel(ctx, `Cercanía ${(value * 100).toFixed(0)}%`, { x: p.x + 4 * unit, y: p.y + 4 * unit }, '#fff')
    }
  }

  function onPointerUp(e: PointerEvent<HTMLCanvasElement>) {
    const start = dragRef.current
    dragRef.current = null
    if (!start || !readyRef.current || (countLine && runRef.current)) return
    const end = toImage(e)
    if (distance(start, end) < 8) return
    if (countLine) {
      marksRef.current.line = [start, end]
      if (progress || result) invalidateTrafficAnalysis()
      else show()
      return
    }
    const box: [Point, Point] = [
      { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y) },
      { x: Math.max(start.x, end.x), y: Math.max(start.y, end.y) },
    ]
    if (task.type === 'exemplar') marksRef.current.exemplar = box
    else marksRef.current.zone = box
    show()
    const ctx = context(canvasRef.current!)
    ctx.strokeStyle = '#fbbf24'
    ctx.lineWidth = Math.max(2, ctx.canvas.width / 320)
    ctx.beginPath()
    ctx.rect(box[0].x, box[0].y, box[1].x - box[0].x, box[1].y - box[0].y)
    ctx.stroke()
    if (!running) void run()
  }

  function changePrompt(prompt: string) {
    if (prompt === settings.prompt) return
    stop()
    sessionRef.current = null
    setResult(null)
    if (readyRef.current) {
      setError('')
      show()
    }
    setSettings({ ...settings, prompt })
  }

  function changeCapacity(capacity: number) {
    if (!isValidCapacity(capacity)) {
      stop()
      setResult(null)
      if (readyRef.current) show()
    }
    setSettings({ ...settings, capacity })
  }

  const scale = measurementScale(reference, referenceMeters)
  const invalidLength = !isValidReferenceLength(referenceMeters)
  const invalidReference = !invalidLength && reference.length === 2 && scale === null
  const invalidPolygon = mode === 'area' && isSelfIntersecting(points)
  const invalidPrice = !isValidUnitPrice(unitPrice)
  const invalidPerSquareMeter = !isValidUnitsPerSquareMeter(perSquareMeter)
  const invalidPrompt = task.type === 'prompt' && !settings.prompt.trim()
  const invalidCapacity = task.type === 'detect' && task.zone === 'capacity' && !isValidCapacity(settings.capacity)

  useEffect(() => {
    if (task.type !== 'measure' || !ready) return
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
  }, [reference, points, mode, task.type, ready, show])

  const count = result?.stats[0]?.value
  const hasThreshold = task.type in DEFAULT_THRESHOLD
  const hasBackgroundColor = task.type === 'people-mask' && task.effect === 'replace'
  const hasFrameRate = task.type !== 'measure' && source?.kind === 'video'
  const canAnalyze = ready && (source?.kind !== 'video' || videoDuration !== null) && !invalidPrompt && !invalidCapacity
  const canPlay = ready && videoDuration !== null && !running
  const videoProgress = progress && progress.duration !== null ? { ...progress, duration: progress.duration } : null
  const percent = videoProgress ? Math.floor(videoProgress.time / videoProgress.duration * 100) : 0

  function exportTraffic() {
    if (!progress || progress.state === 'running') return
    const runStatus = progress.state === 'complete' ? 'completo' : 'parcial'
    const runScale = validDuration(progress.pixelsPerMeter) ? String(progress.pixelsPerMeter) : ''
    const events = sessionRef.current?.events.slice(0, reportedEventsRef.current) ?? []
    const rows = events.map((e) => `${e.time.toFixed(2)},${COCO[e.classId]},${e.direction > 0 ? '+1' : '-1'},${e.speedKmh?.toFixed(1) ?? ''},${runScale},${runStatus}`)
    download(
      `conteo-${runStatus}-${runScale ? `${runScale}px-m` : 'sin-escala'}.csv`,
      ['tiempo_s,clase,sentido,velocidad_kmh,px_per_m,estado', ...rows].join('\n'),
      'text/csv',
    )
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-3">
        {task.type === 'exemplar' && <p className="text-sm text-slate-300">Arrastra un rectángulo alrededor de un solo objeto en la imagen; luego pulsa «Analizar» para contar los similares.</p>}
        <div className="flex flex-wrap items-center gap-2">
          {examples.length > 1 ? (
            <label className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
              <Sparkles size={16} aria-hidden="true" /> Ejemplo
              <select
                className={inputClass}
                value={activeExample?.id ?? ''}
                onChange={(e) => {
                  const example = examples.find(({ id }) => id === e.target.value)
                  if (example) void openExample(example)
                }}
              >
                <option value="" disabled>Elegir ejemplo</option>
                {examples.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
          ) : <Button onClick={() => void openExample(examples[0])}><Sparkles size={16} /> Ejemplo</Button>}
          <label className={`${fileLabelFocus} inline-flex cursor-pointer items-center gap-2 rounded-xl bg-slate-800/70 px-3.5 py-2 text-sm ring-1 ring-inset ring-slate-700 hover:bg-slate-700`}>
            <ImagePlus size={16} /> Subir foto o video
            <input
              type="file"
              accept="image/*,video/*"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) open({ kind: file.type.startsWith('video') ? 'video' : 'image', url: URL.createObjectURL(file) })
                e.target.value = ''
              }}
            />
          </label>
          {source?.kind === 'camera' ? (
            <>
              <Button onClick={() => open(null)}><Camera size={16} /> Apagar cámara</Button>
              <Button onClick={snapshot} disabled={!ready}>Tomar foto</Button>
            </>
          ) : <Button onClick={startCamera}><Camera size={16} /> Cámara en vivo</Button>}
          {task.type !== 'measure' && <div className="ml-auto flex gap-2">
            {running ? (
              <Button variant="primary" onClick={stopAnalysis}>
                {source?.kind === 'image' ? <Square size={16} /> : <Pause size={16} />} Detener análisis
              </Button>
            ) : (
              <Button variant="primary" onClick={run} disabled={!canAnalyze}>
                {source?.kind === 'image' ? <ScanSearch size={16} /> : <Play size={16} />} Analizar
              </Button>
            )}
          </div>}
        </div>
        {stoppedWhileLoading && <p role="status" className="rounded-xl bg-cyan-400/10 p-3 text-sm text-cyan-100">Análisis detenido. La carga del modelo continúa en segundo plano.</p>}
        {needsReanalysis && <p role="status" className="rounded-xl bg-amber-400/10 p-3 text-sm text-amber-100">Línea o calibración modificada. Vuelve a ejecutar Analizar para actualizar resultados y CSV.</p>}
        {error && <p role="alert" className="rounded-xl bg-rose-500/15 p-3 text-sm text-rose-200">{error}</p>}
        <div className="relative flex justify-center overflow-hidden rounded-2xl border border-slate-800 bg-black/60">
          <video
            ref={videoRef}
            muted
            playsInline
            aria-hidden="true"
            className={source && source.kind !== 'image' ? 'pointer-events-none absolute inset-0 h-full w-full object-contain' : 'hidden'}
          />
          <canvas
            ref={canvasRef}
            onPointerDown={onPointerDown}
            onPointerUp={onPointerUp}
            onPointerCancel={() => { dragRef.current = null }}
            className="relative max-h-[68vh] w-full touch-none object-contain"
            style={{ aspectRatio: `${size.width}/${size.height}`, maxWidth: `calc(68vh * ${size.width / size.height})`, cursor: (needsDrag && !(countLine && running)) || task.type === 'measure' || task.type === 'depth' ? 'crosshair' : 'default' }}
          />
          {status && <div role="status" className="absolute bottom-3 left-3 rounded-lg bg-slate-950/85 px-3 py-1.5 text-xs text-cyan-200">{status}</div>}
        </div>
        {source?.kind === 'video' && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-2">
            <Button onClick={togglePlayback} disabled={!canPlay}>
              {playing ? <Pause size={16} /> : <Play size={16} />} {playing ? 'Pausar' : 'Reproducir'}
            </Button>
            <input
              type="range"
              aria-label="Posición del video"
              min="0"
              max={videoDuration ?? 0}
              step="0.01"
              value={videoTime}
              onChange={(e) => scrub(Number(e.target.value))}
              disabled={!canPlay}
              className="min-w-24 flex-1 accent-cyan-400"
            />
            <span className="pr-1 text-xs tabular-nums text-slate-300">{formatVideoTime(videoTime)} / {formatVideoTime(videoDuration ?? 0)}</span>
          </div>
        )}
        {videoProgress && (
          <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-xs text-cyan-200">
            <progress aria-label="Progreso del análisis" value={percent} max={100} className="block h-2 w-full accent-cyan-400" />
            <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
              <span aria-live={videoProgress.state === 'running' ? 'off' : 'polite'}>
                {videoProgress.state === 'complete' ? 'Completado' :
                  videoProgress.state === 'stopped' ? `Detenido en ${videoProgress.time.toFixed(1)}s / ${videoProgress.duration.toFixed(1)}s (parcial)` :
                  `Analizando video: ${videoProgress.time.toFixed(1)} s de ${videoProgress.duration.toFixed(1)} s`}
              </span>
              <span>{percent}%</span>
            </div>
          </div>
        )}
      </div>

      <div className="space-y-3">
        {task.type === 'prompt' && (
          <Card title="¿Qué quieres encontrar?">
            <div className="mb-3 flex flex-wrap gap-2">
              {task.prompts.map((p) => (
                <Button key={p.en} variant={settings.prompt === p.en ? 'active' : 'ghost'} onClick={() => changePrompt(p.en)}>
                  {p.label}
                </Button>
              ))}
            </div>
            <input aria-label="Descripción del objeto en inglés" className={`${inputClass} w-full`} value={settings.prompt} onChange={(e) => changePrompt(e.target.value)} placeholder="Descripción en inglés, p. ej. a red cup" aria-invalid={invalidPrompt} />
            {invalidPrompt && <p role="alert" className="mt-2 text-xs text-rose-200">{PROMPT_REQUIRED}</p>}
            <p className="mt-2 text-xs text-slate-500">El modelo (CLIPSeg) entiende descripciones en inglés.</p>
            {task.ppe && <p className="mt-2 text-xs text-slate-400">Las regiones son coincidencias visuales orientativas; no cuentan equipos ni certifican el cumplimiento de seguridad.</p>}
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
                <input type="number" step="0.01" min="0.001" className={`${inputClass} w-24`} value={numberValue(referenceMeters)} onChange={(e) => setReferenceMeters(e.target.valueAsNumber)} aria-invalid={invalidLength} />
              </Field>
              {invalidLength && <p role="alert" className="text-xs text-rose-200">El largo de referencia debe ser mayor que cero.</p>}
              {invalidReference && <p role="alert" className="text-xs text-rose-200">Marca dos puntos distintos para calibrar la referencia.</p>}
              {invalidPolygon && <p role="alert" className="text-xs text-rose-200">Traza el contorno en orden, sin cruzar los lados.</p>}
              <p className="text-xs text-slate-500">Marca 2 puntos sobre algo de tamaño conocido (un ladrillo mide ~0,24 m) y luego mide en el mismo plano.</p>
              <div className="grid grid-cols-2 gap-2">
                <Stat label="distancia" value={scale && mode === 'distance' && points.length === 2 ? `${(distance(points[0], points[1]) / scale).toFixed(2)} m` : '—'} />
                <Stat label="área" value={scale && mode === 'area' && points.length > 2 && !invalidPolygon ? `${(polygonArea(points) / scale ** 2).toFixed(2)} m²` : '—'} />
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
            {countLine && progress && (
              <p className="mt-2 text-xs text-slate-400">
                {validDuration(progress.pixelsPerMeter) ? `Estimación con escala de ${progress.pixelsPerMeter} px/m.` : 'Sin calibrar: solo conteo.'}
              </p>
            )}
          </Card>
        )}

        {task.type === 'exemplar' && (
          <Card title="Cálculo rápido">
            <div className="space-y-2">
              <Field label="Precio por unidad">
                <input type="number" min="0" step="any" className={`${inputClass} w-28`} value={numberValue(unitPrice)} onChange={(e) => setUnitPrice(e.target.valueAsNumber)} aria-invalid={invalidPrice} />
              </Field>
              {invalidPrice && <p role="alert" className="text-xs text-rose-200">El precio por unidad debe ser cero o mayor.</p>}
              {task.unit === 'ladrillos' && (
                <Field label="Unidades por m²">
                  <input type="number" min="0" step="any" className={`${inputClass} w-28`} value={numberValue(perSquareMeter)} onChange={(e) => setPerSquareMeter(e.target.valueAsNumber)} aria-invalid={invalidPerSquareMeter} />
                </Field>
              )}
              {task.unit === 'ladrillos' && invalidPerSquareMeter && <p role="alert" className="text-xs text-rose-200">Las unidades por m² deben ser mayores que cero.</p>}
              {typeof count === 'number' && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <Stat label="costo estimado" value={invalidPrice ? '—' : (count * unitPrice || 0).toLocaleString('es')} />
                  {task.unit === 'ladrillos' && <Stat label="m² equivalentes" value={!invalidPerSquareMeter ? (count / perSquareMeter).toFixed(2) : '—'} />}
                </div>
              )}
            </div>
          </Card>
        )}

        {(hasThreshold || hasBackgroundColor || hasFrameRate) && (
          <Card title="Ajustes">
            <div className="space-y-3">
              {hasThreshold && (
                <Field label={`${task.type === 'exemplar' ? 'Parecido mínimo' : 'Confianza mínima'} ${(settings.threshold * 100).toFixed(0)}%`}>
                  <input type="range" min="0.1" max="0.9" step="0.05" value={settings.threshold} disabled={running && countLine} onChange={(e) => setSettings({ ...settings, threshold: Number(e.target.value) })} />
                </Field>
              )}
              {task.type === 'detect' && task.zone === 'capacity' && (
                <>
                  <Field label="Aforo máximo">
                    <input type="number" min="1" className={`${inputClass} w-24`} value={numberValue(settings.capacity)} onChange={(e) => changeCapacity(e.target.valueAsNumber)} aria-invalid={invalidCapacity} />
                  </Field>
                  {invalidCapacity && <p role="alert" className="text-xs text-rose-200">{capacityError}</p>}
                </>
              )}
              {countLine && (
                <>
                  <Field label="Píxeles por metro">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      className={`${inputClass} w-24`}
                      value={settings.pixelsPerMeter || ''}
                      disabled={running}
                      onChange={(e) => {
                        const pixelsPerMeter = Number(e.target.value)
                        if (runRef.current || pixelsPerMeter === settingsRef.current.pixelsPerMeter) return
                        setSettings((current) => ({ ...current, pixelsPerMeter }))
                        invalidateTrafficAnalysis()
                      }}
                    />
                  </Field>
                  <p className="text-xs text-slate-400">
                    {!validDuration(settings.pixelsPerMeter) ? 'Sin calibrar.' :
                      settings.pixelsPerMeter === activeExample?.scalePxPerM ? 'Escala de referencia del ejemplo.' : 'Escala ingresada por el usuario.'}{' '}
                    La velocidad es aproximada: usa una cámara fija y calibra la escala sobre el plano de la vía. Deja la escala vacía para solo contar.
                  </p>
                  <p className="text-xs text-slate-400">Antes de analizar, arrastra sobre la imagen para dibujar la línea de conteo. El signo indica el lado hacia el que cruza el objeto.</p>
                </>
              )}
              {task.type === 'detect' && task.zone === 'inside' && <p className="text-xs text-slate-500">Arrastra sobre la imagen para dibujar la zona.</p>}
              {hasBackgroundColor && (
                <Field label="Color de fondo">
                  <input type="color" value={settings.color} onChange={(e) => setSettings({ ...settings, color: e.target.value })} />
                </Field>
              )}
              {hasFrameRate && (
                <Field label="Fotogramas analizados por segundo">
                  <select className={inputClass} value={fps} disabled={running} onChange={(e) => setFps(Number(e.target.value))}>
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

        {countLine && progress && progress.state !== 'running' && (
          <Button onClick={exportTraffic}>
            <Download size={14} /> Exportar CSV
          </Button>
        )}
      </div>
    </div>
  )
}

export function cameraErrorMessage(error: unknown) {
  const name = error && typeof error === 'object' && 'name' in error ? error.name : undefined
  const message = errorText(error)
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || /requested device not found|no camera/i.test(message)) {
    return 'No se encontró ninguna cámara disponible. Puedes cargar una foto o un video para analizar.'
  }
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Permiso de cámara denegado. Autoriza el acceso o carga una foto o un video para analizar.'
  }
  return `No se pudo abrir la cámara: ${message}`
}

function validDuration(duration: number) {
  return Number.isFinite(duration) && duration > 0
}

function formatVideoTime(time: number) {
  const tenths = Math.floor(time * 10)
  const minutes = String(Math.floor(tenths / 600)).padStart(2, '0')
  const seconds = String(Math.floor(tenths / 10) % 60).padStart(2, '0')
  return `${minutes}:${seconds}.${tenths % 10}`
}

function videoError(video: HTMLVideoElement) {
  return new Error(video.error?.code === 3 || video.error?.code === 4
    ? 'No se pudo abrir el video. El archivo puede estar dañado o usar un formato no compatible.'
    : 'No se pudo cargar el video. Vuelve a abrir el archivo o elige otro.')
}

function seek(video: HTMLVideoElement, time: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason)
    if (video.error) return reject(videoError(video))
    const listeners = new AbortController()
    const finish = (failure?: unknown) => {
      clearTimeout(timeout)
      listeners.abort()
      if (failure) reject(failure)
      else resolve()
    }
    const ready = () => {
      if (!video.seeking && video.readyState >= 2 && Math.abs(video.currentTime - time) < 0.001) finish()
    }
    const timeout = setTimeout(() => finish(new Error('No se pudo leer un fotograma del video a tiempo. Prueba otro archivo.')), 10000)
    const options = { signal: listeners.signal }
    signal.addEventListener('abort', () => finish(signal.reason), options)
    video.addEventListener('seeked', ready, options)
    video.addEventListener('loadeddata', ready, options)
    video.addEventListener('error', () => finish(videoError(video)), options)
    try {
      if (Math.abs(video.currentTime - time) >= 0.001) video.currentTime = time
      ready()
    } catch (e) {
      finish(e)
    }
  })
}
