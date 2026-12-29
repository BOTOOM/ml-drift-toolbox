import { Camera, Download, ImagePlus, Pause, Play, ScanSearch, Sparkles, Square } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'
import { PROMPT_REQUIRED } from '../engines/clipseg'
import { nextFrame } from '../engines/runtime'
import { formatMeasuredArea, formatMeasuredDistance, isValidCapacity, isValidReferenceLength, isValidUnitPrice, isValidUnitsPerSquareMeter, measurementScale, polygonArea } from '../lib/analysis'
import { correctExemplarMatch, manualMarkRadius, NO_CORRECTIONS, summarizeExemplarCount, type ExemplarCorrections } from '../lib/exemplarCorrections'
import { canDragExemplar, isExemplarBox, isExemplarDrag } from '../lib/exemplarSelection'
import { canDraw, drawTarget } from '../lib/canvasGesture'
import { clampPoint, distance, isSelfIntersecting, type Point } from '../lib/geometry'
import { context, makeCanvas } from '../lib/image'
import type { Sample, VisionSample, VisionTask } from '../tools/catalog'
import { createSession, depthAt, drawCanvasLabel, drawCountingLine, drawExemplarMarks, trafficCsv, type Marks, type Result, type Session, type Settings } from './analyzers'
import { Button, Card, CopyButton, download, errorText, Field, fileButtonClass, fileLabelFocus, inputClass, ProgressBar, Stat, Steps } from './common'
import { PHOTO_SAMPLES, sampleUrl, visionExamples, type PhotoSample, type VisionExample } from './samples'

type Source = { kind: 'image'; url: string; photoSample?: PhotoSample; example?: VisionExample } | { kind: 'video'; url: string; example?: VisionExample } | { kind: 'camera'; stream: MediaStream }
const EDIT_LABELS = { line: 'Mover línea', zone: 'Editar zona', exemplar: 'Rodear ejemplar' }
type MeasureMode = 'reference' | 'distance' | 'area'
type RunProgress = {
  state: 'running' | 'complete' | 'stopped'
  time: number
  duration: number | null
  pixelsPerMeter: number
}

const DEFAULT_THRESHOLD: Partial<Record<VisionTask['type'], number>> = { detect: 0.35, pose: 0.4, face: 0.6, exemplar: 0.6, prompt: 0.4 }
const EMPTY_SIZE = { width: 16, height: 9 }
const capacityError = 'El aforo máximo debe ser un número entero de al menos 1.'
const TAP_TOLERANCE = 8
const numberValue = (value: number) => Number.isNaN(value) ? '' : value

const defaultMarks = (w: number, h: number): Marks => ({
  line: [{ x: w * 0.03, y: h * 0.68 }, { x: w * 0.97, y: h * 0.68 }],
  zone: [{ x: w * 0.25, y: h * 0.35 }, { x: w * 0.75, y: h * 0.98 }],
  exemplar: null,
})

const sampleSource = async (sample: Sample): Promise<Source> => {
  const url = await sampleUrl(sample)
  if (sample === 'bultos') {
    const photoSample: PhotoSample = {
      id: sample,
      label: 'Cajas en almacén',
      note: 'Pulsa «Analizar» para contar las 10 cajas o dibuja otro recuadro para cambiar el patrón.',
      url: () => url,
      preset: { exemplar: [{ x: 35 / 800, y: 25 / 500 }, { x: 205 / 800, y: 165 / 500 }] },
    }
    return { kind: 'image', url, photoSample }
  }
  return { kind: sample === 'trafico' ? 'video' : 'image', url }
}

const photoSource = (photoSample: PhotoSample): Source => ({ kind: 'image', url: photoSample.url(), photoSample })

const selectionBox = (a: Point, b: Point): [Point, Point] => [
  { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) },
  { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) },
]

function drawSelection(ctx: CanvasRenderingContext2D, [a, b]: [Point, Point], dashed = false) {
  ctx.save()
  ctx.strokeStyle = '#fbbf24'
  ctx.lineWidth = Math.max(2, ctx.canvas.width / 320)
  if (dashed) ctx.setLineDash([10, 6])
  ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y)
  ctx.restore()
}

export function VisionWorkspace({ toolId, task, sample }: { toolId: string; task: VisionTask; sample: VisionSample }) {
  const photoSamples = typeof sample === 'string' ? undefined : sample
  const defaultThreshold = DEFAULT_THRESHOLD[task.type] ?? 0.4
  const photoZone = task.type === 'detect' && task.zone === 'inside'
  const [source, setSource] = useState<Source | null>(null)
  const sourceRef = useRef<Source | null>(null)
  const sourceRequest = useRef(0)
  const [ready, setReady] = useState(false)
  const readyRef = useRef(false)
  const [settings, setSettings] = useState<Settings>({
    threshold: defaultThreshold,
    capacity: 5,
    pixelsPerMeter: 0,
    prompt: task.type === 'prompt' ? task.prompts[0].en : '',
    color: '#16a34a',
  })
  const [result, setResult] = useState<Result | null>(null)
  const [touchDrawArmed, setTouchDrawArmed] = useState(false)
  const [correctionHistory, setCorrectionHistory] = useState<ExemplarCorrections[]>([])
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
  const tapRef = useRef<(Point & { pointerId: number }) | null>(null)
  const exemplarDragRef = useRef<{ pointerId: number; start: Point; client: Point; draft: boolean } | null>(null)
  const [distancePoints, setDistancePoints] = useState<Point[]>([])
  const [areaPoints, setAreaPoints] = useState<Point[]>([])
  const [reference, setReference] = useState<Point[]>([])
  const [referenceMeters, setReferenceMeters] = useState(NaN)
  const [mode, setMode] = useState<MeasureMode>('reference')
  const [unitPrice, setUnitPrice] = useState(1200)
  const [perSquareMeter, setPerSquareMeter] = useState(55)
  const countLine = task.type === 'detect' && !!task.line
  const target = drawTarget(task)
  const photoExemplar = task.type === 'exemplar' && source?.kind === 'image'
  const automaticMatches = photoExemplar ? result?.exemplarMatches : undefined
  const corrections = correctionHistory.at(-1) ?? NO_CORRECTIONS
  const correcting = automaticMatches !== undefined && !touchDrawArmed
  const scale = measurementScale(reference, referenceMeters)
  const points = mode === 'area' ? areaPoints : mode === 'distance' ? distancePoints : reference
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

  const show = useCallback((draft?: [Point, Point]) => {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.width = frameRef.current.width
    canvas.height = frameRef.current.height
    const ctx = context(canvas)
    ctx.drawImage(frameRef.current, 0, 0)
    if (countLine && readyRef.current) drawCountingLine(ctx, marksRef.current.line)
    if (sourceRef.current?.kind === 'image' && readyRef.current) {
      const box = draft ?? marksRef.current.exemplar ?? (photoZone ? marksRef.current.zone : null)
      if (box) drawSelection(ctx, box, photoZone && !draft)
    }
  }, [countLine, photoZone])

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

  const resetMeasurement = useCallback(() => {
    setDistancePoints([])
    setAreaPoints([])
    setReference([])
    setReferenceMeters(NaN)
    setMode('reference')
  }, [])

  const resetExemplarReview = useCallback(() => {
    setTouchDrawArmed(false)
    setCorrectionHistory([])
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
    tapRef.current = null
    exemplarDragRef.current = null
    resetExemplarReview()
    setVideoDuration(null)
    setVideoTime(0)
    setPlaying(false)
    resetMeasurement()
    show()
  }, [clearAnalysis, resetExemplarReview, resetMeasurement, show, stop])

  const open = useCallback((next: Source | null) => {
    sourceRequest.current++
    clearFrame()
    const previous = sourceRef.current
    if (previous?.kind === 'camera') previous.stream.getTracks().forEach((track) => track.stop())
    setError('')
    if (next?.kind === 'image' && !next.photoSample && previous?.kind === 'image' && previous.photoSample) {
      setSettings((s) => ({ ...s, threshold: defaultThreshold }))
    }
    sourceRef.current = next
    setSource(next)
    const pixelsPerMeter = next && next.kind !== 'camera' ? next.example?.scalePxPerM ?? 0 : 0
    setSettings((current) => ({ ...current, pixelsPerMeter }))
  }, [clearFrame, defaultThreshold])

  const openExample = useCallback(async (example?: VisionExample) => {
    const request = ++sourceRequest.current
    try {
      const next: Source = example ? { kind: example.kind, url: example.url, example }
        : typeof sample === 'string' ? await sampleSource(sample) : photoSource(PHOTO_SAMPLES[sample[0]])
      if (sourceRequest.current === request) open(next)
    } catch (e) {
      if (sourceRequest.current === request) setError(errorText(e))
    }
  }, [sample, open])

  useEffect(() => {
    void openExample(typeof sample === 'string' ? visionExamples(toolId)[0] : undefined)
    return () => { sourceRequest.current++ }
  }, [toolId, sample, openExample])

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
      image.onload = () => {
        if (!loaded(image) || !source.photoSample) return
        const preset = source.photoSample.preset
        const { width, height } = frameRef.current
        const point = ({ x, y }: Point): Point => ({ x: x * width, y: y * height })
        const pair = ([a, b]: [Point, Point]): [Point, Point] => [point(a), point(b)]
        if (task.type === 'exemplar') {
          if (preset?.exemplar) marksRef.current.exemplar = pair(preset.exemplar)
          setSettings((s) => ({ ...s, threshold: preset?.threshold ?? defaultThreshold }))
        }
        if (photoZone && preset?.zone) marksRef.current.zone = pair(preset.zone)
        if (task.type === 'measure' && preset?.reference && preset.referenceMeters !== undefined) {
          setReference(pair(preset.reference))
          setReferenceMeters(preset.referenceMeters)
          setDistancePoints(preset.measure?.map(point) ?? [])
          setAreaPoints(preset.area?.map(point) ?? [])
          setMode(preset.measure ? 'distance' : preset.area ? 'area' : 'reference')
        }
        show()
      }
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
  }, [source, clearFrame, grab, show, defaultThreshold, photoZone, task.type])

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
    if (source.kind === 'image' && (dragRef.current || exemplarDragRef.current)) return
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
    setTouchDrawArmed(false)
    const runSettings = settingsRef.current
    if (photoExemplar) {
      resetExemplarReview()
      setResult(null)
      show()
    }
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

  const needsDrag = target !== null
  const tapMode = task.type === 'measure' || task.type === 'depth' || correcting

  const showExemplar = useCallback((draft?: [Point, Point]) => {
    show(draft)
    if (!draft && automaticMatches && canvasRef.current) {
      drawExemplarMarks(context(canvasRef.current), automaticMatches, corrections)
    }
  }, [show, automaticMatches, corrections])

  function invalidateTrafficAnalysis() {
    if (!progress && !result) return
    clearAnalysis()
    setStoppedWhileLoading(false)
    setNeedsReanalysis(true)
    show()
  }

  function onPointerDown(e: PointerEvent<HTMLCanvasElement>) {
    if (!readyRef.current || (countLine && runRef.current)) return
    if (photoExemplar) {
      if (!e.isPrimary || e.button !== 0 || runRef.current || exemplarDragRef.current) return
      if (canDragExemplar(e.pointerType, touchDrawArmed)) {
        exemplarDragRef.current = {
          pointerId: e.pointerId,
          start: toImage(e),
          client: { x: e.clientX, y: e.clientY },
          draft: false,
        }
        e.currentTarget.setPointerCapture(e.pointerId)
        return
      }
      if (!correcting) return
    }
    if (tapMode && e.isPrimary && e.button === 0) {
      tapRef.current = { x: e.clientX, y: e.clientY, pointerId: e.pointerId }
      return
    }
    const p = toImage(e)
    if (needsDrag) {
      if (!e.isPrimary || !canDraw(e.pointerType, touchDrawArmed)) return
      dragRef.current = p
      e.currentTarget.setPointerCapture(e.pointerId)
      if (source?.kind === 'image' && !countLine) {
        if (runRef.current) stop()
        setError('')
        setResult(null)
        show(selectionBox(p, p))
      }
    }
  }

  function placeTap(e: PointerEvent<HTMLCanvasElement>) {
    const p = toImage(e)
    if (correcting) {
      const radius = manualMarkRadius(e.currentTarget.width)
      setCorrectionHistory((history) => [...history, correctExemplarMatch(automaticMatches, history.at(-1) ?? NO_CORRECTIONS, p, radius)])
    } else if (task.type === 'measure') {
      if (mode === 'reference') setReference((r) => (r.length >= 2 ? [p] : [...r, p]))
      else if (scale !== null && mode === 'distance') setDistancePoints((all) => (all.length >= 2 ? [p] : [...all, p]))
      else if (scale !== null) setAreaPoints((all) => [...all, p])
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

  function onPointerMove(e: PointerEvent<HTMLCanvasElement>) {
    const exemplarDrag = exemplarDragRef.current
    if (exemplarDrag?.pointerId === e.pointerId) {
      if (exemplarDrag.draft || isExemplarDrag(exemplarDrag.client, { x: e.clientX, y: e.clientY })) {
        exemplarDrag.draft = true
        showExemplar(selectionBox(exemplarDrag.start, toImage(e)))
      }
      return
    }
    const tap = tapRef.current
    if (tap?.pointerId === e.pointerId && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > TAP_TOLERANCE) tapRef.current = null
    if (dragRef.current && source?.kind === 'image' && !countLine) {
      show(selectionBox(dragRef.current, toImage(e)))
    }
  }

  function onPointerCancel(e: PointerEvent<HTMLCanvasElement>) {
    if (tapRef.current?.pointerId === e.pointerId) tapRef.current = null
    const exemplarDrag = exemplarDragRef.current
    if (exemplarDrag?.pointerId === e.pointerId) {
      exemplarDragRef.current = null
      setTouchDrawArmed(false)
      if (exemplarDrag.draft) showExemplar()
      return
    }
    const dragging = dragRef.current
    dragRef.current = null
    if (dragging) setTouchDrawArmed(false)
    if (dragging && source?.kind === 'image' && !countLine) show()
  }

  function onPointerUp(e: PointerEvent<HTMLCanvasElement>) {
    const exemplarDrag = exemplarDragRef.current
    if (exemplarDrag?.pointerId === e.pointerId) {
      exemplarDragRef.current = null
      setTouchDrawArmed(false)
      const box = selectionBox(exemplarDrag.start, toImage(e))
      const moved = isExemplarDrag(exemplarDrag.client, { x: e.clientX, y: e.clientY })
      if (moved && isExemplarBox(box)) {
        marksRef.current.exemplar = box
        void run()
      } else if (exemplarDrag.draft) showExemplar()
      else if (!moved && correcting) placeTap(e)
      return
    }
    if (tapMode) {
      const tap = tapRef.current
      if (tap?.pointerId !== e.pointerId) return
      tapRef.current = null
      if (readyRef.current && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) <= TAP_TOLERANCE) placeTap(e)
      return
    }
    if (!e.isPrimary) return
    const start = dragRef.current
    dragRef.current = null
    if (start) setTouchDrawArmed(false)
    if (!start || !readyRef.current || (countLine && runRef.current)) return
    const end = toImage(e)
    if (distance(start, end) < 8) {
      if (source?.kind === 'image' && !countLine) show()
      return
    }
    if (countLine) {
      marksRef.current.line = [start, end]
      if (progress || result) invalidateTrafficAnalysis()
      else show()
      return
    }
    const box = selectionBox(start, end)
    if (task.type === 'exemplar') marksRef.current.exemplar = box
    else marksRef.current.zone = box
    show()
    if (source?.kind !== 'image') drawSelection(context(canvasRef.current!), box)
    if (!runRef.current) void run()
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

  const invalidLength = !isValidReferenceLength(referenceMeters)
  const invalidReference = !invalidLength && reference.length === 2 && scale === null
  const invalidPolygon = mode === 'area' && isSelfIntersecting(points)
  const measuredDistance = scale && mode === 'distance' && points.length === 2 ? distance(points[0], points[1]) / scale : null
  const measuredArea = scale && mode === 'area' && points.length > 2 && !invalidPolygon ? polygonArea(points) / scale ** 2 : null
  const distanceReading = measuredDistance === null ? null : formatMeasuredDistance(measuredDistance)
  const areaReading = measuredArea === null ? null : formatMeasuredArea(measuredArea)
  const measurementReading = distanceReading ?? areaReading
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
    if (mode !== 'reference') {
      path(points, '#ff5a1f', mode === 'area' && points.length > 2)
      if (measurementReading) {
        const center = points.reduce((p, next) => ({ x: p.x + next.x / points.length, y: p.y + next.y / points.length }), { x: 0, y: 0 })
        drawCanvasLabel(ctx, measurementReading, { x: center.x + 6 * unit, y: center.y + 6 * unit }, '#ff5a1f')
      }
    }
  }, [reference, points, mode, task.type, ready, show, measurementReading])

  function undoMeasurePoint() {
    const undo = (all: Point[]) => all.slice(0, -1)
    if (mode === 'reference') setReference(undo)
    else if (mode === 'distance') setDistancePoints(undo)
    else setAreaPoints(undo)
  }

  useEffect(() => {
    if (photoExemplar && result) showExemplar()
  }, [photoExemplar, result, showExemplar])

  const count = result?.stats[0]?.value
  const countSummary = typeof count === 'number' && task.type === 'exemplar'
    ? summarizeExemplarCount(count, corrections, unitPrice, perSquareMeter) : null
  const corrected = !!(countSummary?.removed || countSummary?.added)
  const countBreakdown = countSummary
    ? `${countSummary.estimated} estimadas · ${countSummary.removed} quitadas · ${countSummary.added} añadidas`
    : ''
  const costText = countSummary?.cost?.toLocaleString('es') ?? '—'
  const areaText = countSummary?.area?.toFixed(2) ?? '—'
  const countCopyText = !countSummary ? '' : [
    `${corrected ? 'Conteo corregido' : 'Estimación automática'}: ${countSummary.total}`,
    countBreakdown,
    `Costo estimado: ${costText}`,
    ...(task.type === 'exemplar' && task.unit === 'ladrillos' ? [`m² equivalentes: ${areaText}`] : []),
  ].join('\n')
  const hasThreshold = task.type in DEFAULT_THRESHOLD
  const hasBackgroundColor = task.type === 'people-mask' && task.effect === 'replace'
  const hasFrameRate = task.type !== 'measure' && source?.kind === 'video'
  const canAnalyze = ready && (source?.kind !== 'video' || videoDuration !== null) && !invalidPrompt && !invalidCapacity
  const canPlay = ready && videoDuration !== null && !running
  const videoProgress = progress && progress.duration !== null ? { ...progress, duration: progress.duration } : null
  const percent = videoProgress ? Math.floor(videoProgress.time / videoProgress.duration * 100) : 0

  function exportExemplarImage() {
    if (!automaticMatches || !countSummary) return
    const frame = frameRef.current
    const output = makeCanvas(frame.width, frame.height)
    const ctx = context(output)
    ctx.drawImage(frame, 0, 0)
    drawExemplarMarks(ctx, automaticMatches, corrections)
    const name = `conteo-${corrected ? 'corregido' : 'estimado'}-${countSummary.total}.png`
    output.toBlob((blob) => {
      if (!blob) {
        setError('No se pudo guardar la imagen con marcas.')
        return
      }
      const url = URL.createObjectURL(blob)
      Object.assign(document.createElement('a'), { href: url, download: name }).click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    }, 'image/png')
  }

  function exportTraffic() {
    if (!progress || progress.state === 'running') return
    const runStatus = progress.state === 'complete' ? 'completo' : 'parcial'
    const runScale = validDuration(progress.pixelsPerMeter) ? String(progress.pixelsPerMeter) : ''
    const events = sessionRef.current?.events.slice(0, reportedEventsRef.current) ?? []
    download(
      `conteo-${runStatus}-${runScale ? `${runScale}px-m` : 'sin-escala'}.csv`,
      trafficCsv(events, runScale, runStatus),
      'text/csv',
    )
  }

  function saveImage() {
    Object.assign(document.createElement('a'), { href: canvasRef.current!.toDataURL('image/png'), download: 'resultado.png' }).click()
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_260px] xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-3">
        {photoSamples && (
          <div className="flex gap-2 overflow-x-auto *:shrink-0 sm:flex-wrap sm:items-center" role="group" aria-label="Fotos de ejemplo">
            <span className="label mr-1 max-sm:sr-only">Fotos de ejemplo</span>
            {photoSamples.map((id) => {
              const photo = PHOTO_SAMPLES[id]
              const selected = source?.kind === 'image' && source.photoSample?.id === id
              return <Button key={id} variant={selected ? 'active' : 'ghost'} aria-pressed={selected} onClick={() => open(photoSource(photo))}>{photo.label}</Button>
            })}
            {examples.filter((example) => example.kind === 'video').map((example) => (
              <Button key={example.id} variant={activeExample?.id === example.id ? 'active' : 'ghost'} aria-pressed={activeExample?.id === example.id} onClick={() => void openExample(example)}>{example.label}</Button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {!photoSamples && (examples.length > 1 ? (
            <label className="flex flex-wrap items-center gap-2 text-sm">
              <Sparkles size={16} aria-hidden="true" className="max-sm:hidden" /> <span className="max-sm:sr-only">Ejemplo</span>
              <select
                className={`${inputClass} min-h-10`}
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
          ) : <Button onClick={() => void openExample(examples[0])}><Sparkles size={16} className="max-sm:hidden" /> <span><span className="max-sm:sr-only">Usar </span><span className="max-sm:capitalize">ejemplo</span></span></Button>)}
          <label className={`${fileLabelFocus} ${fileButtonClass}`}>
            <ImagePlus size={16} className="max-sm:hidden" /> <span>Subir<span className="max-sm:sr-only"> foto o video</span></span>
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
          ) : <Button onClick={startCamera}><Camera size={16} className="max-sm:hidden" /> <span>Cámara<span className="max-sm:sr-only"> en vivo</span></span></Button>}
          {task.type !== 'measure' && <div className="flex grow gap-2 *:flex-1 sm:ml-auto sm:grow-0 sm:*:min-w-40">
            {running ? (
              <Button variant="primary" onClick={stopAnalysis}>
                {source?.kind === 'image' ? <Square size={16} /> : <Pause size={16} />} <span>Detener<span className="max-sm:sr-only"> análisis</span></span>
              </Button>
            ) : (
              <Button variant="primary" onClick={run} disabled={!canAnalyze}>
                {source?.kind === 'image' ? <ScanSearch size={16} /> : <Play size={16} />} Analizar
              </Button>
            )}
          </div>}
        </div>
        {stoppedWhileLoading && <p role="status" className="border-l-2 border-ink bg-panel p-3 text-sm">Análisis detenido. La carga del modelo continúa en segundo plano.</p>}
        {needsReanalysis && <p role="status" className="border-l-2 border-signal bg-panel p-3 text-sm">Línea o calibración modificada. Vuelve a ejecutar Analizar para actualizar resultados y CSV.</p>}
        {error && <p role="alert" className="border-l-2 border-danger bg-panel p-3 text-sm text-danger">{error}</p>}
        <div className="bg-screen">
        <div className="flex items-center justify-between gap-3 border-b border-white/15 px-3 py-1.5 font-mono text-[11px] tracking-wider text-white/60 uppercase max-sm:hidden">
          <span>{source?.kind === 'camera' ? 'Cámara en vivo' : source?.kind === 'video' ? 'Video' : 'Imagen'}</span>
          <span className="tabular-nums">{ready ? `${size.width} × ${size.height}` : 'cargando'}</span>
        </div>
        <div className="relative flex min-h-56 items-center justify-center overflow-hidden">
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
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
            onLostPointerCapture={photoExemplar ? onPointerCancel : undefined}
            className={`relative max-h-[68vh] w-full object-contain ${touchDrawArmed ? 'touch-none' : 'touch-pan-y'}`}
            style={{ aspectRatio: `${size.width}/${size.height}`, maxWidth: `calc(68vh * ${size.width / size.height})`, cursor: (needsDrag && !(countLine && running)) || tapMode ? 'crosshair' : 'default' }}
          />
          {status && <div role="status" className="absolute bottom-0 left-0 bg-signal px-3 py-1.5 font-mono text-xs text-ink">{status}</div>}
        </div>
        </div>
        {target && !photoExemplar && (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant={touchDrawArmed ? 'active' : 'ghost'} disabled={!ready || (running && countLine)} onClick={() => setTouchDrawArmed(!touchDrawArmed)}>
              {touchDrawArmed ? 'Cancelar' : EDIT_LABELS[target]}
            </Button>
            {touchDrawArmed && target !== 'exemplar' && <p role="status" className="text-sm text-muted">Arrastra sobre la imagen. Al soltar podrás volver a desplazarte.</p>}
          </div>
        )}
        {task.type === 'exemplar' && (
          <div className="space-y-2">
            {photoExemplar && (
              <div className="flex flex-wrap gap-2">
                <Button variant={touchDrawArmed ? 'active' : 'ghost'} disabled={!ready || running} onClick={() => setTouchDrawArmed(!touchDrawArmed)}>
                  {touchDrawArmed ? 'Cancelar selección' : marksRef.current.exemplar ? 'Cambiar ejemplar' : 'Rodear ejemplar'}
                </Button>
                {automaticMatches && (
                  <>
                    <Button variant={correcting ? 'active' : 'ghost'} aria-pressed={correcting} onClick={() => setTouchDrawArmed(false)}>Corregir marcas</Button>
                    <Button disabled={touchDrawArmed || !correctionHistory.length} onClick={() => setCorrectionHistory((history) => history.slice(0, -1))}>Deshacer corrección</Button>
                    <Button disabled={touchDrawArmed || !correctionHistory.length} onClick={() => setCorrectionHistory([])}>Restaurar estimación</Button>
                  </>
                )}
              </div>
            )}
            <p className="text-sm text-muted">{touchDrawArmed
              ? 'Arrastra desde una esquina del ejemplar hasta la opuesta. Al soltar podrás volver a desplazarte.'
              : photoExemplar
                ? 'Con ratón, arrastra directamente sobre un objeto. En pantalla táctil, pulsa «Rodear ejemplar» o «Cambiar ejemplar» antes de arrastrar.'
                : 'Rodea un solo objeto: el conteo empieza al soltar. En pantalla táctil, pulsa antes «Rodear ejemplar».'}</p>
            {correcting && <p className="text-sm text-muted">Toca un recuadro verde para quitar una coincidencia falsa. Toca un objeto sin marcar para añadir un punto azul; tócalo de nuevo para quitarlo.</p>}
            {!correcting && !touchDrawArmed && <p className="text-sm text-muted">Pulsa «Analizar» para usar una selección de ejemplo o repetir el conteo tras ajustar el parecido mínimo.</p>}
          </div>
        )}
        {source?.kind === 'video' && (
          <div className="flex flex-wrap items-center gap-3 border border-line bg-panel p-2">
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
              className="min-w-24 flex-1"
            />
            <span className="pr-1 font-mono text-xs tabular-nums">{formatVideoTime(videoTime)} / {formatVideoTime(videoDuration ?? 0)}</span>
          </div>
        )}
        {videoProgress && (
          <div className="space-y-2 border border-line bg-panel p-3 font-mono text-xs">
            <ProgressBar label="Progreso del análisis" percent={percent} />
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
        {source?.kind === 'image' && source.photoSample && <p className="text-sm text-muted"><strong className="text-ink">Sobre el ejemplo:</strong> {source.photoSample.note}</p>}
        <Steps steps={guideFor(task)} />
      </div>

      <div className="space-y-3">
        {!result && task.type !== 'measure' && (
          <Card title="Resultados">
            <p className="text-sm text-muted">{running ? 'Analizando…' : 'Aquí aparecerán las cifras cuando pulses «Analizar».'}</p>
          </Card>
        )}
        {result && result.stats.length > 0 && (
          <Card title="Resultados">
            <div className="grid grid-cols-2 gap-2">
              {result.stats.map((s) => (
                <Stat key={s.label} {...s} />
              ))}
              {corrected && countSummary && <Stat label="conteo corregido" value={countSummary.total} />}
            </div>
            {automaticMatches && (
              <>
                <p className="mt-2 text-sm text-muted" aria-live="polite">{countBreakdown}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <CopyButton text={countCopyText} />
                  <Button onClick={exportExemplarImage}><Download size={14} /> Guardar imagen con marcas</Button>
                </div>
              </>
            )}
            {result.note && <p className="mt-2 text-xs text-muted">{result.note}</p>}
            {countLine && progress && (
              <p className="mt-2 text-xs text-muted">
                {validDuration(progress.pixelsPerMeter) ? `Estimación con escala de ${progress.pixelsPerMeter} px/m.` : 'Sin calibrar: solo conteo.'}
              </p>
            )}
          </Card>
        )}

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
            {invalidPrompt && <p role="alert" className="mt-2 text-xs text-danger">{PROMPT_REQUIRED}</p>}
            <p className="mt-2 text-xs text-muted">El modelo (CLIPSeg) entiende descripciones en inglés.</p>
            {task.ppe && <p className="mt-2 text-xs text-muted">Las regiones son coincidencias visuales orientativas; no cuentan equipos ni certifican el cumplimiento de seguridad.</p>}
          </Card>
        )}

        {task.type === 'measure' && (
          <Card title="Medición">
            <div className="space-y-3">
              <p className="text-sm font-semibold">Paso 1: Calibrar referencia</p>
              <p className="text-xs text-muted">{scale === null ? 'Marca los dos extremos de una longitud conocida en la foto e indica cuánto mide.' : 'Referencia calibrada. La línea amarilla indica la escala.'}</p>
              {mode !== 'reference' && <Button onClick={() => setMode('reference')}>Editar referencia</Button>}
              <Field label="Largo real de la referencia (m)">
                <input type="number" step="0.01" min="0.001" className={`${inputClass} w-24`} value={numberValue(referenceMeters)} onChange={(e) => setReferenceMeters(e.target.valueAsNumber)} aria-invalid={invalidLength} />
              </Field>
              {invalidLength && (!Number.isNaN(referenceMeters) || reference.length === 2) && <p role="alert" className="text-xs text-danger">El largo de referencia debe ser mayor que cero.</p>}
              {invalidReference && <p role="alert" className="text-xs text-danger">Marca dos puntos distintos para calibrar la referencia.</p>}
              <p className="text-sm font-semibold text-ink">Paso 2: Medir distancia o área</p>
              <div className="flex flex-wrap gap-2">
                {(['distance', 'area'] as const).map((m) => (
                  <Button key={m} variant={mode === m ? 'active' : 'ghost'} aria-pressed={mode === m} disabled={!ready || scale === null} onClick={() => setMode(m)}>
                    {m === 'distance' ? 'Distancia' : 'Área'}
                  </Button>
                ))}
              </div>
              <p className="text-xs text-muted">{scale === null ? 'Completa la referencia para medir.' : mode === 'area' ? 'Marca las esquinas del contorno en orden (al menos tres).' : mode === 'distance' ? 'Marca los dos extremos de la distancia.' : 'Elige qué quieres medir.'}</p>
              {invalidPolygon && <p role="alert" className="text-xs text-danger">Traza el contorno en orden, sin cruzar los lados.</p>}
              <p className="text-xs text-muted">La escala calibrada solo sirve para objetos en el mismo plano que la referencia.</p>
              <div className="grid grid-cols-2 gap-2">
                <Stat label="distancia" value={distanceReading ?? '—'} />
                <Stat label="área" value={areaReading ?? '—'} />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button disabled={!ready || !points.length} onClick={undoMeasurePoint}>Deshacer último punto</Button>
                <Button disabled={!ready || !(reference.length || distancePoints.length || areaPoints.length || !Number.isNaN(referenceMeters))} onClick={resetMeasurement}>Reiniciar</Button>
                {measurementReading && <CopyButton text={measurementReading} />}
              </div>
            </div>
          </Card>
        )}

        {task.type === 'exemplar' && (
          <Card title="Cálculo rápido">
            <div className="space-y-2">
              <Field label="Precio por unidad">
                <input type="number" min="0" step="any" className={`${inputClass} w-28`} value={numberValue(unitPrice)} onChange={(e) => setUnitPrice(e.target.valueAsNumber)} aria-invalid={invalidPrice} />
              </Field>
              {invalidPrice && <p role="alert" className="text-xs text-danger">El precio por unidad debe ser cero o mayor.</p>}
              {task.unit === 'ladrillos' && (
                <Field label="Unidades por m²">
                  <input type="number" min="0" step="any" className={`${inputClass} w-28`} value={numberValue(perSquareMeter)} onChange={(e) => setPerSquareMeter(e.target.valueAsNumber)} aria-invalid={invalidPerSquareMeter} />
                </Field>
              )}
              {task.unit === 'ladrillos' && invalidPerSquareMeter && <p role="alert" className="text-xs text-danger">Las unidades por m² deben ser mayores que cero.</p>}
              {countSummary && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <Stat label="costo estimado" value={costText} />
                  {task.unit === 'ladrillos' && <Stat label="m² equivalentes" value={areaText} />}
                </div>
              )}
            </div>
          </Card>
        )}

        {result && (result.items.length > 0 || result.text !== undefined) && (
          <Card title="Detalle">
            <ul className="max-h-80 divide-y divide-line overflow-auto font-mono text-xs">
              {result.items.map((item, i) => <li key={i} className="py-1.5">{item}</li>)}
            </ul>
            {result.items.length > 0 && <CopyButton className="mt-2 mr-2" text={result.items.join('\n')} />}
            {result.text !== undefined && (
              <>
                <pre className="max-h-64 overflow-auto whitespace-pre-wrap border border-line bg-panel p-3 font-mono text-xs">{result.text || 'No se encontró texto.'}</pre>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button onClick={() => download(result.answerKey ? 'ejercicio.txt' : 'texto.txt', result.text!)}>
                    <Download size={14} /> {result.answerKey ? 'Descargar ejercicio' : 'Descargar texto'}
                  </Button>
                  {result.answerKey && (
                    <Button onClick={() => download('clave-docente.txt', result.answerKey!)}>
                      <Download size={14} /> Descargar clave docente
                    </Button>
                  )}
                </div>
              </>
            )}
          </Card>
        )}

        {result && !automaticMatches && (
          <Button className="w-full" onClick={saveImage}>
            <Download size={14} /> Guardar imagen con marcas
          </Button>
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
                  {invalidCapacity && <p role="alert" className="text-xs text-danger">{capacityError}</p>}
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
                  <p className="text-xs text-muted">
                    {!validDuration(settings.pixelsPerMeter) ? 'Sin calibrar.' :
                      settings.pixelsPerMeter === activeExample?.scalePxPerM ? 'Escala de referencia del ejemplo.' : 'Escala ingresada por el usuario.'}{' '}
                    La velocidad es aproximada: usa una cámara fija y calibra la escala sobre el plano de la vía. Deja la escala vacía para solo contar.
                  </p>
                  <p className="text-xs text-muted">Antes de analizar, arrastra sobre la imagen para dibujar la línea de conteo (en pantalla táctil, pulsa antes «Mover línea»). El signo indica el lado hacia el que cruza el objeto.</p>
                </>
              )}
              {task.type === 'detect' && task.zone === 'inside' && <p className="text-xs text-muted">Arrastra sobre la imagen para dibujar la zona. En pantalla táctil, pulsa antes «Editar zona».</p>}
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

        {countLine && progress && progress.state !== 'running' && (
          <Button onClick={exportTraffic}>
            <Download size={14} /> Exportar CSV
          </Button>
        )}
      </div>
    </div>
  )
}

function guideFor(task: VisionTask) {
  const load = 'Usa el ejemplo, sube un archivo o abre la cámara'
  if (task.type === 'measure') return [load, 'Marca dos puntos de largo conocido', 'Mide distancias o áreas']
  if (task.type === 'exemplar') return [load, 'Rodea un solo objeto con un recuadro', 'Lee el conteo y el cálculo']
  if (task.type === 'prompt') return [load, 'Elige o escribe qué buscar', 'Pulsa «Analizar»']
  if (task.type === 'detect' && task.line) return [load, 'Arrastra para colocar la línea', 'Pulsa «Analizar»']
  if (task.type === 'detect' && task.zone === 'inside') return [load, 'Arrastra para dibujar la zona', 'Vigila las alertas']
  return [load, 'Pulsa «Analizar»', 'Revisa y guarda el resultado']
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
