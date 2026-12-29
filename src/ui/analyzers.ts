import { loadClipSeg, CLIPSEG_SIZE, PROMPT_REQUIRED } from '../engines/clipseg'
import { loadOcr } from '../engines/ocr'
import { loadClassifier, loadDepth, loadDetector, loadFaceDetector, loadPlantIdentifier, loadPose, loadSelfieSegmenter, loadStreetSegmenter, type DepthMap, type Keypoint } from '../engines/vision'
import { angle, extractAmounts, findPlates, findTotal, isValidCapacity, repCounter, wasteBin } from '../lib/analysis'
import { placeLabel, pointInPolygon, type Box, type Detection, type Point } from '../lib/geometry'
import { context, heat, makeCanvas, type Frame } from '../lib/image'
import { CITYSCAPES, CLASS, COCO } from '../lib/labels'
import { findRegions } from '../lib/regions'
import { gray, hasTemplateDetail, matchTemplate } from '../lib/template'
import { anchor, countCrossings, speedKmh, Tracker, type CrossEvent } from '../lib/tracker'
import type { VisionTask } from '../tools/catalog'

export interface Settings {
  threshold: number
  capacity: number
  pixelsPerMeter: number
  prompt: string
  color: string
}

export interface Marks {
  line: [Point, Point]
  zone: [Point, Point]
  exemplar: [Point, Point] | null
}

export interface Result {
  stats: { label: string; value: string | number; alert?: boolean }[]
  items: string[]
  text?: string
  note?: string
}

export interface FrameInfo {
  time: number
  settings: Settings
  marks: Marks
  onStatus: (status: string) => void
}

export type Analyzer = (frame: Frame, output: CanvasRenderingContext2D, info: FrameInfo) => Promise<Result>

const PALETTE = ['#22d3ee', '#a3e635', '#fbbf24', '#f472b6', '#a78bfa', '#fb7185', '#34d399']

export function drawCanvasLabel(ctx: CanvasRenderingContext2D, label: string, preferred: Point, color: string, occupied?: Box[]) {
  const unit = Math.min(Math.max(1, ctx.canvas.width / 640), ctx.canvas.height / 16)
  ctx.font = `600 ${12 * unit}px system-ui`
  ctx.textBaseline = 'middle'
  const w = Math.min(ctx.canvas.width, Math.ceil(ctx.measureText(label).width + 8 * unit))
  const h = Math.min(ctx.canvas.height, Math.ceil(16 * unit))
  const rect = placeLabel(ctx.canvas, { ...preferred, w, h }, occupied ?? [])
  if (!rect) return
  occupied?.push(rect)
  ctx.fillStyle = color
  ctx.fillRect(rect.x, rect.y, w, h)
  ctx.fillStyle = '#020617'
  const padding = Math.min(4 * unit, w / 4)
  ctx.fillText(label, rect.x + padding, rect.y + h / 2, w - padding * 2)
}

export function drawBox(ctx: CanvasRenderingContext2D, box: Box, label: string, color: string) {
  const unit = Math.max(1, ctx.canvas.width / 640)
  ctx.strokeStyle = color
  ctx.lineWidth = 2 * unit
  ctx.strokeRect(box.x, box.y, box.w, box.h)
  if (label) drawCanvasLabel(ctx, label, { x: box.x, y: box.y - 16 * unit }, color)
}

/** Paints a low-resolution per-pixel RGBA map over the whole output canvas. */
function overlay(ctx: CanvasRenderingContext2D, width: number, height: number, paint: (i: number, rgba: Uint8ClampedArray) => void) {
  const canvas = makeCanvas(width, height)
  const c = context(canvas)
  const image = c.createImageData(width, height)
  for (let i = 0; i < width * height; i++) paint(i, image.data.subarray(i * 4, i * 4 + 4) as Uint8ClampedArray<ArrayBuffer>)
  c.putImageData(image, 0, 0)
  ctx.drawImage(canvas, 0, 0, ctx.canvas.width, ctx.canvas.height)
}

const rectPolygon = ([a, b]: [Point, Point]) => [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }]

export function drawCountingLine(ctx: CanvasRenderingContext2D, [a, b]: Marks['line']) {
  const length = Math.hypot(b.x - a.x, b.y - a.y)
  if (!length) return
  const unit = Math.max(1, ctx.canvas.width / 640)
  ctx.save()
  ctx.strokeStyle = ctx.fillStyle = '#fbbf24'
  ctx.lineWidth = 3 * unit
  ctx.beginPath()
  ctx.moveTo(a.x, a.y)
  ctx.lineTo(b.x, b.y)
  ctx.stroke()
  ctx.font = `600 ${12 * unit}px system-ui`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.strokeStyle = '#020617'
  for (const direction of [1, -1]) {
    const x = (a.x + b.x) / 2 - direction * (b.y - a.y) / length * 14 * unit
    const y = (a.y + b.y) / 2 + direction * (b.x - a.x) / length * 14 * unit
    const label = direction > 0 ? '+1' : '-1'
    ctx.strokeText(label, x, y)
    ctx.fillText(label, x, y)
  }
  ctx.restore()
}

const tally = (labels: string[]) => {
  const counts = new Map<string, number>()
  labels.forEach((l) => counts.set(l, (counts.get(l) ?? 0) + 1))
  return [...counts].sort((a, b) => b[1] - a[1])
}

const trafficGroup = (event: CrossEvent) => event.classId === CLASS.person ? 'persona_detectada' : 'vehiculo'

export function summarizeTraffic(events: CrossEvent[], pixelsPerMeter: number): Result {
  const vehicles = events.filter((event) => trafficGroup(event) === 'vehiculo')
  const people = events.filter((event) => trafficGroup(event) === 'persona_detectada')
  const speeds = vehicles.flatMap(({ speedKmh }) => speedKmh === null ? [] : [speedKmh])
  const stats: Result['stats'] = [
    { label: 'Vehículos que cruzaron', value: vehicles.length },
    { label: 'Personas detectadas', value: people.length },
    { label: 'Vehículos · sentido A (+1)', value: vehicles.filter(({ direction }) => direction === 1).length },
    { label: 'Personas detectadas · sentido A (+1)', value: people.filter(({ direction }) => direction === 1).length },
    { label: 'Vehículos · sentido B (−1)', value: vehicles.filter(({ direction }) => direction === -1).length },
    { label: 'Personas detectadas · sentido B (−1)', value: people.filter(({ direction }) => direction === -1).length },
    { label: 'velocidad media vehicular (km/h)', value: speeds.length ? (speeds.reduce((sum, speed) => sum + speed, 0) / speeds.length).toFixed(1) : '—' },
  ]
  if (pixelsPerMeter > 0 && Number.isFinite(pixelsPerMeter)) {
    stats.push({ label: 'vehículos con velocidad estimada', value: speeds.length })
  }
  const items = tally(vehicles.map(({ classId }) => COCO[classId])).map(([label, n]) => `Cruces de vehículos · ${label}: ${n}`)
  if (people.length) items.push(`Cruces de personas detectadas: ${people.length}`)
  const note = people.length
    ? vehicles.length
      ? 'Las detecciones de personas pueden incluir ocupantes de motos o bicicletas. Son cruces detectados, no un conteo de personas únicas.'
      : 'Son cruces detectados, no un conteo de personas únicas.'
    : undefined
  return { stats, items, note }
}

export function trafficCsv(events: CrossEvent[], scale: string, status: 'completo' | 'parcial') {
  const rows = events.map((event) => [
    event.time.toFixed(2), COCO[event.classId], event.direction > 0 ? '+1' : '-1',
    event.speedKmh?.toFixed(1) ?? '', scale, status, trafficGroup(event),
  ].join(','))
  return ['tiempo_s,clase,sentido,velocidad_kmh,px_per_m,estado,grupo', ...rows].join('\n')
}

export const depthAt = (map: DepthMap, x: number, y: number) =>
  map.values[Math.min(map.height - 1, Math.floor(y * map.height)) * map.width + Math.min(map.width - 1, Math.floor(x * map.width))]

export interface Session {
  analyze: Analyzer
  events: CrossEvent[]
  depth?: DepthMap
}

/** Loads the models a task needs and returns a stateful per-frame analyzer (state = tracks and counts). */
export async function createSession(task: VisionTask, video: boolean): Promise<Session> {
  const session: Session = { events: [], analyze: async () => ({ stats: [], items: [] }) }

  if (task.type === 'detect') {
    const detect = await loadDetector()
    const tracker = new Tracker()
    let alerts = 0
    session.analyze = async (frame, ctx, { time, settings, marks }) => {
      if (task.zone === 'capacity' && !isValidCapacity(settings.capacity)) return { stats: [], items: [] }
      const found = (await detect(frame, settings.threshold)).filter((d) => !task.classes || task.classes.includes(d.classId))
      const tracks = video ? tracker.update(found, time) : null
      const shown: (Detection & { id?: number })[] = tracks ?? found
      const zone = rectPolygon(marks.zone)
      let inside = 0
      const annotations = shown.map((d) => {
        const within = task.zone === 'inside' && pointInPolygon(anchor(d), zone)
        if (within) inside++
        const track = tracks?.find((t) => t.id === d.id)
        const previous = track?.history.at(-2)
        if (within && previous && !pointInPolygon(previous.p, zone)) alerts++
        const speed = track && task.line ? speedKmh(track, settings.pixelsPerMeter) : null
        const label = `${COCO[d.classId]}${d.id ? ` #${d.id}` : ''}${speed !== null ? ` ${speed.toFixed(0)} km/h` : ''} ${(d.score * 100).toFixed(0)}%`
        const color = within ? '#fb7185' : PALETTE[d.classId % PALETTE.length]
        drawBox(ctx, d, '', color)
        return { box: d, label, color }
      })
      const stats: Result['stats'] = []
      let items = tally(shown.map((d) => COCO[d.classId])).map(([label, n]) => `${label}: ${n}`)
      let note: string | undefined
      if (task.line) {
        const [a, b] = marks.line
        if (tracks) session.events.push(...countCrossings(tracks, a, b, time, settings.pixelsPerMeter))
        drawCountingLine(ctx, marks.line)
        const traffic = summarizeTraffic(session.events, settings.pixelsPerMeter)
        stats.push(...traffic.stats)
        note = traffic.note
        items = [
          ...traffic.items,
          ...items.map((i) => `En pantalla · ${i}`),
        ]
      }
      if (task.zone === 'inside') {
        ctx.strokeStyle = inside ? '#fb7185' : '#fbbf24'
        ctx.setLineDash([10, 6])
        ctx.strokeRect(marks.zone[0].x, marks.zone[0].y, marks.zone[1].x - marks.zone[0].x, marks.zone[1].y - marks.zone[0].y)
        ctx.setLineDash([])
        stats.push({ label: 'personas en la zona', value: inside, alert: inside > 0 })
        if (video) stats.push({ label: 'entradas detectadas', value: alerts })
      }
      if (task.zone === 'capacity') {
        const over = shown.length > settings.capacity
        stats.push({ label: over ? `¡Aforo superado! (máx. ${settings.capacity})` : `personas (máx. ${settings.capacity})`, value: shown.length, alert: over })
      }
      if (!stats.length) stats.push({ label: 'objetos en pantalla', value: shown.length })
      const labels: Box[] = []
      const labelHeight = 16 * Math.max(1, ctx.canvas.width / 640)
      for (const { box, label, color } of annotations) {
        drawCanvasLabel(ctx, label, { x: box.x, y: box.y - labelHeight }, color, labels)
      }
      return { stats, items, note }
    }
  } else if (task.type === 'prompt') {
    const segment = await loadClipSeg()
    session.analyze = async (frame, ctx, { settings }) => {
      const prompt = settings.prompt.trim()
      if (!prompt) return { stats: [], items: [PROMPT_REQUIRED] }
      const prob = await segment(frame, prompt)
      overlay(ctx, CLIPSEG_SIZE, CLIPSEG_SIZE, (i, px) => {
        if (prob[i] >= settings.threshold) px.set([34, 211, 238, 70 + 130 * prob[i]])
      })
      const regions = findRegions(prob, CLIPSEG_SIZE, CLIPSEG_SIZE, settings.threshold, 80)
      const sx = frame.width / CLIPSEG_SIZE
      const sy = frame.height / CLIPSEG_SIZE
      regions.forEach((r) => drawBox(ctx, { x: r.x * sx, y: r.y * sy, w: r.w * sx, h: r.h * sy }, `${(r.score * 100).toFixed(0)}%`, '#22d3ee'))
      const area = regions.reduce((s, r) => s + r.area, 0) / (CLIPSEG_SIZE * CLIPSEG_SIZE)
      return {
        stats: [
          { label: 'regiones detectadas', value: regions.length },
          { label: 'de la imagen', value: `${(area * 100).toFixed(1)}%` },
        ],
        items: regions.length ? [] : ['Sin coincidencias. Prueba reducir la Confianza mínima o cambiar la descripción.'],
      }
    }
  } else if (task.type === 'exemplar') {
    session.analyze = async (frame, ctx, { settings, marks }) => {
      if (!marks.exemplar) return { stats: [], items: ['Arrastra un rectángulo alrededor de UN ejemplar para contarlos todos.'] }
      const [a, b] = marks.exemplar
      const scale = Math.min(1, 640 / Math.max(frame.width, frame.height))
      const small = makeCanvas(frame.width * scale, frame.height * scale)
      context(small).drawImage(frame, 0, 0, small.width, small.height)
      const image = gray(context(small).getImageData(0, 0, small.width, small.height).data, small.width, small.height)
      const sx = small.width / frame.width
      const sy = small.height / frame.height
      const x = Math.round(a.x * sx)
      const y = Math.round(a.y * sy)
      const box = { x, y, w: Math.round(b.x * sx) - x, h: Math.round(b.y * sy) - y }
      if (box.w < 6 || box.h < 6) return { stats: [], items: ['El ejemplar es muy pequeño.'] }
      const template = gray(context(small).getImageData(box.x, box.y, box.w, box.h).data, box.w, box.h)
      if (!hasTemplateDetail(template)) return { stats: [], items: ['El ejemplar tiene poco contraste. Amplía la selección para incluir bordes o textura.'] }
      const matches = matchTemplate(image, template, settings.threshold, box.w * box.h > 300 ? 2 : 1)
      matches.forEach((m, i) => drawBox(ctx, { x: m.x / sx, y: m.y / sy, w: m.w / sx, h: m.h / sy }, `${i + 1}`, '#a3e635'))
      return { stats: [{ label: 'coincidencias visuales estimadas', value: matches.length }], items: [`Posibles ${task.unit}; verifica las coincidencias antes de usar el conteo.`] }
    }
  } else if (task.type === 'depth') {
    const estimate = await loadDepth()
    session.analyze = async (frame, ctx) => {
      const map = await estimate(frame)
      session.depth = map
      overlay(ctx, map.width, map.height, (i, px) => px.set([...heat(map.values[i]), 215]))
      return { stats: [], items: ['Cálido = cerca, oscuro = lejos (profundidad relativa, no metros).', 'Haz clic en la imagen para leer un punto.'] }
    }
  } else if (task.type === 'classify' || task.type === 'plant') {
    const classify = task.type === 'plant' ? await loadPlantIdentifier() : await loadClassifier()
    session.analyze = async (frame) => {
      const top = await classify(frame)
      const best = top[0]
      if (!best) return { stats: [], items: ['No se obtuvieron predicciones visuales.'] }
      return {
        stats: [{ label: 'predicción visual más probable', value: best.label }],
        items: [
          'Predicciones aproximadas, ordenadas por puntuación del modelo; no son una identificación definitiva.',
          ...(task.type === 'classify' && task.guide === 'residuos' ? [`Orientación según la predicción: ${wasteBin(best.label)}. Verifica el material y las normas locales; no es una recomendación oficial.`] : []),
          ...top.map((t, i) => `${i + 1}. ${t.label} — ${(t.score * 100).toFixed(1)}%`),
        ],
      }
    }
  } else if (task.type === 'people-mask') {
    const segment = await loadSelfieSegmenter()
    session.analyze = async (frame, ctx, { settings }) => {
      const map = await segment(frame)
      const mask = makeCanvas(map.width, map.height)
      const mc = context(mask)
      const image = mc.createImageData(map.width, map.height)
      let person = 0
      map.classes.forEach((c, i) => {
        if (c) {
          person++
          image.data[i * 4 + 3] = 255
        }
      })
      mc.putImageData(image, 0, 0)
      const cut = makeCanvas(frame.width, frame.height)
      const cc = context(cut)
      cc.drawImage(mask, 0, 0, frame.width, frame.height)
      cc.globalCompositeOperation = 'source-in'
      cc.drawImage(frame, 0, 0)
      if (task.effect === 'replace') {
        ctx.fillStyle = settings.color
        ctx.fillRect(0, 0, frame.width, frame.height)
      } else {
        ctx.filter = `blur(${Math.max(6, frame.width / 60)}px)`
        ctx.drawImage(frame, 0, 0)
        ctx.filter = 'none'
      }
      ctx.drawImage(cut, 0, 0)
      return { stats: [{ label: 'del encuadre es primer plano', value: `${((person / map.classes.length) * 100).toFixed(0)}%` }], items: [] }
    }
  } else if (task.type === 'street') {
    const segment = await loadStreetSegmenter()
    session.analyze = async (frame, ctx) => {
      const map = await segment(frame)
      overlay(ctx, map.width, map.height, (i, px) => px.set([...CITYSCAPES[map.classes[i]].color, 150]))
      const counts = tally(Array.from(map.classes, (c) => CITYSCAPES[c].name))
      return { stats: [], items: counts.map(([name, n]) => `${name}: ${((n / map.classes.length) * 100).toFixed(1)}%`) }
    }
  } else if (task.type === 'pose') {
    const detect = await loadDetector()
    const pose = await loadPose()
    const count = repCounter()
    session.analyze = async (frame, ctx, { settings }) => {
      const people = (await detect(frame, settings.threshold))
        .filter((d) => d.classId === 0)
        .sort((a, b) => b.w * b.h - a.w * a.h)
        .slice(0, 4)
      const stats: Result['stats'] = [{ label: 'personas analizadas', value: people.length }]
      const items: string[] = []
      for (const [index, person] of people.entries()) {
        const k = await pose(frame, person)
        drawSkeleton(ctx, k)
        const mid = (a: number, b: number) => ({ x: (k[a].x + k[b].x) / 2, y: (k[a].y + k[b].y) / 2 })
        const shoulders = mid(5, 6)
        const hips = mid(11, 12)
        const trunk = (Math.atan2(Math.abs(shoulders.x - hips.x), hips.y - shoulders.y) * 180) / Math.PI
        const knee = Math.min(angle(k[11], k[13], k[15]), angle(k[12], k[14], k[16]))
        if (task.mode === 'ergonomia') {
          const risk = trunk > 60 || knee < 60 ? 'ALTO' : trunk > 20 || knee < 120 ? 'MEDIO' : 'BAJO'
          drawBox(ctx, person, `riesgo ${risk}`, risk === 'ALTO' ? '#fb7185' : risk === 'MEDIO' ? '#fbbf24' : '#a3e635')
          items.push(`Persona ${index + 1}: tronco ${trunk.toFixed(0)}°, rodilla ${knee.toFixed(0)}° → riesgo ${risk}`)
        } else if (task.mode === 'caida') {
          const fallen = trunk > 60
          drawBox(ctx, person, fallen ? '¡posible caída!' : 'de pie', fallen ? '#fb7185' : '#a3e635')
          items.push(`Persona ${index + 1}: inclinación del tronco ${trunk.toFixed(0)}° → ${fallen ? 'posible caída' : 'de pie'}`)
          if (fallen) stats.push({ label: 'posible caída', value: '⚠️', alert: true })
        } else {
          const elbow = angle(k[5], k[7], k[9])
          items.push(`Persona ${index + 1}: codo ${elbow.toFixed(0)}°, rodilla ${knee.toFixed(0)}°`)
          if (index === 0 && video) stats.push({ label: 'sentadillas', value: count(knee) })
        }
      }
      return { stats, items }
    }
  } else if (task.type === 'face') {
    const detect = await loadFaceDetector()
    session.analyze = async (frame, ctx, { settings }) => {
      const faces = await detect(frame, settings.threshold)
      for (const f of faces) {
        if (task.effect === 'blur') {
          ctx.save()
          ctx.beginPath()
          ctx.ellipse(f.x + f.w / 2, f.y + f.h / 2, f.w * 0.65, f.h * 0.65, 0, 0, Math.PI * 2)
          ctx.clip()
          ctx.filter = `blur(${Math.max(8, f.w / 5)}px)`
          ctx.drawImage(frame, 0, 0)
          ctx.restore()
        } else drawBox(ctx, f, `${(f.score * 100).toFixed(0)}%`, '#f472b6')
      }
      return { stats: [{ label: task.effect === 'blur' ? 'rostros difuminados' : 'rostros', value: faces.length }], items: [] }
    }
  } else if (task.type === 'ocr') {
    const read = await loadOcr()
    session.analyze = async (frame, ctx, { onStatus }) => {
      const lines = await read(frame, (done, total) => onStatus(`Leyendo línea ${done} de ${total}`))
      lines.forEach((l) => drawBox(ctx, l.box, '', '#22d3ee'))
      const texts = lines.map((l) => l.text)
      const plates = task.post === 'plate' ? findPlates(texts) : []
      const amounts = task.post === 'total' ? extractAmounts(texts) : []
      return {
        stats: [
          { label: 'líneas leídas', value: lines.length },
          ...(task.post === 'total'
            ? [
                { label: 'total', value: findTotal(texts)?.toLocaleString('es') ?? '—' },
                { label: 'valores encontrados', value: amounts.length },
              ]
            : []),
          ...(task.post === 'plate' ? [{ label: 'placas detectadas', value: plates.length }] : []),
        ],
        items: plates.map((plate) => `🚘 Placa: ${plate}`),
        text: texts.join('\n'),
      }
    }
  }
  return session
}

const BONES = [[5, 6], [5, 7], [7, 9], [6, 8], [8, 10], [5, 11], [6, 12], [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [0, 5], [0, 6]]

function drawSkeleton(ctx: CanvasRenderingContext2D, k: Keypoint[]) {
  const unit = Math.max(1, ctx.canvas.width / 640)
  ctx.strokeStyle = '#22d3ee'
  ctx.lineWidth = 2.5 * unit
  for (const [a, b] of BONES) {
    if (Math.min(k[a].score, k[b].score) < 0.3) continue
    ctx.beginPath()
    ctx.moveTo(k[a].x, k[a].y)
    ctx.lineTo(k[b].x, k[b].y)
    ctx.stroke()
  }
  ctx.fillStyle = '#f8fafc'
  for (const p of k) if (p.score >= 0.3) ctx.fillRect(p.x - 2 * unit, p.y - 2 * unit, 4 * unit, 4 * unit)
}
