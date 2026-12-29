import { describe, expect, it } from 'vitest'
import { angle, extractAmounts, findPlates, findTotal, formatMeasuredArea, formatMeasuredDistance, isLooping, isValidCapacity, isValidReferenceLength, isValidUnitPrice, isValidUnitsPerSquareMeter, measurementScale, repCounter, wasteBin } from '../src/lib/analysis'
import { ClipTokenizer, float16ToFloat32 } from '../src/lib/clipTokenizer'
import { ctcDecode, textRegions } from '../src/lib/ctc'
import { kaldiFbank, whisperMel } from '../src/lib/dsp'
import { correctExemplarMatch, NO_CORRECTIONS, summarizeExemplarCount } from '../src/lib/exemplarCorrections'
import { canDragExemplar, isExemplarBox, isExemplarDrag } from '../src/lib/exemplarSelection'
import { clampPoint, crossing, iou, isSelfIntersecting, nms, placeLabel, pointInPolygon } from '../src/lib/geometry'
import { CLASS } from '../src/lib/labels'
import { findRegions } from '../src/lib/regions'
import { clusterSpeakers, isNoiseTag, labelSpeakers, normalize, segmentsFromProbabilities } from '../src/lib/speech'
import { hasTemplateDetail, matchTemplate } from '../src/lib/template'
import { countCrossings, speedKmh, Tracker, type CrossEvent } from '../src/lib/tracker'
import { decodeYolox } from '../src/lib/yolox'
import { TOOLS, AREAS, searchTools } from '../src/tools/catalog'
import { buildConversationConfig, buildTranslationPrompt, buildTranslationSystem, createEngineManager, formatLlmError } from '../src/engines/llm'
import { formatMicError } from '../src/ui/AudioWorkspace'
import { summarizeTraffic, trafficCsv } from '../src/ui/analyzers'
import { formatProgressText } from '../src/ui/common'
import { cameraErrorMessage } from '../src/ui/VisionWorkspace'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { FormattedText, parseBlocks, parseInline } from '../src/ui/FormattedText'

const box = (x: number, classId = 2) => ({ x, y: 0, w: 20, h: 20, score: 0.9, classId })

describe('catalog', () => {
  it('offers at least five tools in every area, with unique ids', () => {
    for (const area of AREAS) expect(TOOLS.filter((t) => t.area === area.id).length).toBeGreaterThanOrEqual(5)
    expect(new Set(TOOLS.map((t) => t.id)).size).toBe(TOOLS.length)
  })

  it('matches each word across titles, descriptions, area names and keywords', () => {
    expect(searchTools(' CIVIL  TRAFÍCO ').map((tool) => tool.id)).toEqual(['trafico'])
    expect(searchTools('pantalla aforo').map((tool) => tool.id)).toEqual(['aforo'])
    expect(searchTools('epp guantes').map((tool) => tool.id)).toEqual(['epp'])
    expect(searchTools('seguridad')).toEqual(TOOLS.filter((tool) => tool.area === 'sst'))
  })

  it('returns the whole catalog for whitespace and no tools when a word does not match', () => {
    expect(searchTools(' \t ')).toEqual(TOOLS)
    expect(searchTools('civil micrófono')).toEqual([])
  })

  it('starts portion counting with distinct cookies and keeps the food photo as a challenge', () => {
    expect(TOOLS.find((tool) => tool.id === 'conteo-ingredientes')).toMatchObject({ kind: 'vision', sample: ['galletas', 'comida'] })
  })

  it('provides labeled domain-specific examples for every audio and chat tool', () => {
    const audioTools = TOOLS.filter((t) => t.kind === 'audio')
    expect(audioTools.length).toBeGreaterThan(0)
    for (const tool of audioTools) {
      expect(tool.sample).toBeTruthy()
      expect(tool.examples?.length).toBeGreaterThan(0)
      for (const ex of tool.examples ?? []) {
        expect(ex.label.trim().length).toBeGreaterThan(0)
        expect(ex.description.trim().length).toBeGreaterThan(0)
      }
    }
    const chatTools = TOOLS.filter((t) => t.kind === 'chat')
    expect(chatTools.length).toBeGreaterThan(0)
    for (const tool of chatTools) {
      expect(tool.starters.length).toBeGreaterThanOrEqual(3)
      for (const ex of tool.starters) {
        expect(ex.label.trim().length).toBeGreaterThan(0)
        expect(ex.description.trim().length).toBeGreaterThan(0)
        expect(ex.prompt.trim().length).toBeGreaterThan(30)
        expect(ex.prompt.trim().endsWith(':')).toBe(false)
        if (tool.translator) expect(ex.target).toBeTruthy()
      }
    }
  })
})

describe('measurement readings', () => {
  it('keeps short distances precise and still uses meters for longer distances', () => {
    expect(formatMeasuredDistance(0.0254)).toBe('2,54 cm')
    expect(formatMeasuredDistance(0.04)).toBe('4 cm')
    expect(formatMeasuredDistance(0.00125)).toBe('1,25 mm')
    expect(formatMeasuredDistance(1.25)).toBe('1,25 m')
  })

  it('displays small areas without rounding them to zero', () => {
    expect(formatMeasuredArea(0)).toBe('0 mm²')
    expect(formatMeasuredArea(0.000025)).toBe('25 mm²')
    expect(formatMeasuredArea(0.000625)).toBe('6,25 cm²')
    expect(formatMeasuredArea(1.25)).toBe('1,25 m²')
  })
})

describe('counting', () => {
  it('allows direct mouse selection but reserves unarmed touch for scrolling or taps', () => {
    expect(canDragExemplar('mouse', false)).toBe(true)
    expect(canDragExemplar('touch', false)).toBe(false)
    expect(canDragExemplar('touch', true)).toBe(true)
  })

  it('distinguishes a drag from a tap and rejects collapsed selections', () => {
    const start = { x: 20, y: 30 }
    expect(isExemplarDrag(start, start)).toBe(false)
    expect(isExemplarDrag(start, { x: 22, y: 31 })).toBe(false)
    expect(isExemplarDrag(start, { x: 24, y: 30 })).toBe(true)
    expect(isExemplarBox([start, { x: 20, y: 60 }])).toBe(false)
    expect(isExemplarBox([start, { x: 28, y: 38 }])).toBe(true)
  })

  it('removes individual automatic matches and adds or removes manual marks', () => {
    const matches = [{ x: 0, y: 0, w: 20, h: 20 }, { x: 10, y: 0, w: 20, h: 20 }]
    const removed = correctExemplarMatch(matches, NO_CORRECTIONS, { x: 18, y: 10 }, 2)
    expect(removed).toEqual({ removed: [1], added: [] })
    const p = { x: 26, y: 10 }
    const added = correctExemplarMatch(matches, removed, p, 2)
    expect(added).toEqual({ removed: [1], added: [p] })
    expect(correctExemplarMatch(matches, added, { x: 27, y: 10 }, 2)).toEqual(removed)
    expect(correctExemplarMatch([], NO_CORRECTIONS, p, 2)).toEqual({ removed: [], added: [p] })
  })

  it('calculates costs and area from corrected counts and rejects invalid pricing inputs', () => {
    const edits = { removed: [0], added: Array.from({ length: 8 }, (_, x) => ({ x, y: 1 })) }
    expect(summarizeExemplarCount(29, edits, 2.5, 18)).toEqual({
      estimated: 29, removed: 1, added: 8, total: 36, cost: 90, area: 2,
    })
    expect(summarizeExemplarCount(0, NO_CORRECTIONS, 0, 18)).toMatchObject({ total: 0, cost: 0, area: 0 })
    expect(summarizeExemplarCount(29, edits, -2, 0)).toMatchObject({ total: 36, cost: null, area: null })
  })

  it('clamps selections to the frame and rejects uniform or near-uniform exemplars', () => {
    expect(clampPoint({ x: -5, y: 26 }, 20, 25)).toEqual({ x: 0, y: 25 })
    expect(clampPoint({ x: 3, y: 4 }, 20, 25)).toEqual({ x: 3, y: 4 })
    const template = (values: number[]) => ({ data: new Float32Array(values), width: 2, height: 2 })
    const uniform = template([50, 50, 50, 50])
    const edges = template([0, 50, 50, 0])
    expect(hasTemplateDetail(uniform)).toBe(false)
    expect(hasTemplateDetail(template([50, 50, 51, 51]))).toBe(false)
    expect(hasTemplateDetail(template([]))).toBe(false)
    expect(hasTemplateDetail(edges)).toBe(true)
    expect(matchTemplate(edges, uniform, 0.6)).toEqual([])
    expect(matchTemplate(edges, edges, 0.6)).toHaveLength(1)
  })

  it('fits canvas labels and avoids covered positions or omits labels that cannot fit', () => {
    const canvas = { width: 100, height: 60 }
    const size = { w: 35, h: 18 }
    const first = { x: 65, y: 0, ...size }
    expect(placeLabel(canvas, { x: 98, y: -8, ...size }, [])).toEqual(first)
    const second = placeLabel(canvas, first, [first])
    expect(second).toEqual({ x: 65, y: 18, ...size })
    expect(iou(first, second!)).toBe(0)
    expect(placeLabel(canvas, { x: 0, y: 0, w: 101, h: 10 }, [])).toBeNull()
    expect(placeLabel(canvas, first, [{ x: 0, y: 0, w: 100, h: 60 }])).toBeNull()
  })
  it('suppresses overlapping boxes of the same class only', () => {
    expect(nms([box(0), box(2), box(2, 3)], 0.5)).toHaveLength(2)
  })

  it('detects zone membership and line crossing direction', () => {
    const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]
    expect(pointInPolygon({ x: 5, y: 5 }, square)).toBe(true)
    expect(pointInPolygon({ x: 15, y: 5 }, square)).toBe(false)
    const a = { x: 5, y: 0 }
    const b = { x: 5, y: 10 }
    expect(crossing({ x: 0, y: 5 }, { x: 10, y: 5 }, a, b)).toBe(-crossing({ x: 10, y: 5 }, { x: 0, y: 5 }, a, b))
    expect(crossing({ x: 0, y: 20 }, { x: 10, y: 20 }, a, b)).toBe(0)
  })

  it('counts a tracked vehicle once and estimates its speed', () => {
    const tracker = new Tracker()
    const events = []
    for (let i = 0; i < 10; i++) {
      const tracks = tracker.update([box(i * 10)], i / 10)
      events.push(...countCrossings(tracks, { x: 55, y: -50 }, { x: 55, y: 50 }, i / 10, 10))
    }
    expect(events).toHaveLength(1)
    // 10 px per 0.1 s at 10 px/m is 10 m/s.
    expect(speedKmh(tracker.tracks[0], 10)).toBeCloseTo(36)
  })

  it.each([0, -1, Infinity, NaN])('counts a crossing without estimating speed at an invalid scale (%s)', (scale) => {
    const tracker = new Tracker()
    const events = []
    for (let i = 0; i < 10; i++) {
      const tracks = tracker.update([box(i * 10)], i / 10)
      events.push(...countCrossings(tracks, { x: 55, y: -50 }, { x: 55, y: 50 }, i / 10, scale))
    }
    expect(events).toHaveLength(1)
    expect(events[0].speedKmh).toBeNull()
  })

  it('associates nearby detections only with tracks of the same class', () => {
    const tracker = new Tracker()
    const [car, motorcycle] = tracker.update([box(0, CLASS.car), box(6, CLASS.motorcycle)], 0)
    const tracks = tracker.update([box(0, CLASS.motorcycle), box(6, CLASS.car)], 0.1)
    expect(tracks.map(({ id, classId, x }) => [id, classId, x])).toEqual([
      [car.id, CLASS.car, 6],
      [motorcycle.id, CLASS.motorcycle, 0],
    ])
    expect(tracker.update([box(6, CLASS.truck)], 0.2)[0].hits).toBe(1)
  })

  it('does not count a touch and retreat, but counts moving through a sampled touch', () => {
    const a = { x: 20, y: 0 }
    const b = { x: 20, y: 40 }
    const touch = { x: 20, y: 18 }
    expect(crossing({ x: 25, y: 18 }, touch, a, b)).toBe(0)
    expect(crossing(touch, { x: 25, y: 18 }, a, b)).toBe(0)
    const tracker = new Tracker()
    const events = [15, 10, 15, 10, 5].map((x, time) => countCrossings(tracker.update([box(x)], time), a, b, time, 10))
    expect(events.map((frame) => frame.length)).toEqual([0, 0, 0, 0, 1])
    expect(events[4][0].direction).toBe(1)
  })

  it('does not count moving across an extension of the line through a sampled touch', () => {
    const tracker = new Tracker()
    const a = { x: 20, y: 18 }
    const b = { x: 20, y: 28 }
    const events = [[5, 5], [10, 13], [15, 5]].flatMap(([x, y], time) =>
      countCrossings(tracker.update([{ ...box(x), y }], time), a, b, time, 10),
    )
    expect(events).toEqual([])
  })

  it('counts separate classes in both directions across the same line', () => {
    const tracker = new Tracker()
    const a = { x: 20, y: 0 }
    const b = { x: 20, y: 50 }
    const frame = (x: number) => [
      box(x, CLASS.car),
      { ...box(20 - x, CLASS.motorcycle), y: 8 },
      { ...box(x, CLASS.truck), y: 16 },
      { ...box(20 - x, CLASS.person), y: 24 },
    ]
    expect(countCrossings(tracker.update(frame(5), 0), a, b, 0, 40)).toEqual([])
    const events = countCrossings(tracker.update(frame(15), 1), a, b, 1, 40)
    expect(events.map(({ classId, direction }) => [classId, direction])).toEqual([
      [CLASS.car, -1], [CLASS.motorcycle, 1], [CLASS.truck, -1], [CLASS.person, 1],
    ])
    expect(countCrossings(tracker.update(frame(5), 2), a, b, 2, 40)).toEqual([])
  })

  it('finds every copy of an exemplar', () => {
    const data = new Float32Array(60 * 20)
    for (const left of [2, 22, 42]) for (let y = 4; y < 12; y++) for (let x = 0; x < 10; x++) data[y * 60 + left + x] = 100 + x * 10 + y
    const template = new Float32Array(12 * 10)
    for (let y = 0; y < 10; y++) for (let x = 0; x < 12; x++) template[y * 12 + x] = data[(y + 3) * 60 + x + 1]
    expect(matchTemplate({ data, width: 60, height: 20 }, { data: template, width: 12, height: 10 }, 0.9)).toHaveLength(3)
  })

  it('finds identical 18×18 exemplars on both odd and even coordinates', () => {
    const width = 64
    const height = 32
    const size = 18
    let state = 31
    const template = Float32Array.from({ length: size * size }, () => {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0
      return state >>> 24
    })
    const data = new Float32Array(width * height)
    for (const [x, y] of [[3, 3], [30, 4]]) {
      for (let row = 0; row < size; row++) data.set(template.subarray(row * size, (row + 1) * size), (y + row) * width + x)
    }
    const matches = matchTemplate({ data, width, height }, { data: template, width: size, height: size }, 0.99)
    expect(matches.map(({ x, y }) => [x, y]).sort((a, b) => a[0] - b[0])).toEqual([[3, 3], [30, 4]])
  })

  it('finds connected regions', () => {
    const map = new Float32Array(100)
    for (const i of [11, 12, 21, 22, 77, 78, 87, 88]) map[i] = 1
    expect(findRegions(map, 10, 10, 0.5, 2)).toHaveLength(2)
  })
})

describe('traffic reports', () => {
  const vehicle = { trackId: 1, classId: CLASS.motorcycle, direction: 1, time: 2, speedKmh: 24 }
  const person = { trackId: 2, classId: CLASS.person, direction: 1, time: 2, speedKmh: 80 }
  const bicycle = { trackId: 3, classId: CLASS.bicycle, direction: -1, time: 3, speedKmh: null }
  const values = (events: CrossEvent[], scale: number) =>
    Object.fromEntries(summarizeTraffic(events, scale).stats.map(({ label, value }) => [label, value]))

  it('reports mixed crossing counts and directions separately without assuming unique people', () => {
    const events = [vehicle, person, bicycle]
    expect(values(events, 55)).toEqual({
      'Vehículos que cruzaron': 2,
      'Personas detectadas': 1,
      'Vehículos · sentido A (+1)': 1,
      'Personas detectadas · sentido A (+1)': 1,
      'Vehículos · sentido B (−1)': 1,
      'Personas detectadas · sentido B (−1)': 0,
      'velocidad media vehicular (km/h)': '24.0',
      'vehículos con velocidad estimada': 1,
    })
    const summary = summarizeTraffic(events, 55)
    expect(summary.items).toEqual(['Cruces de vehículos · moto: 1', 'Cruces de vehículos · bicicleta: 1', 'Cruces de personas detectadas: 1'])
    expect(summary.note).toMatch(/ocupantes.*no un conteo de personas únicas/)
  })

  it('keeps empty groups at zero and excludes a person-only run from vehicle speeds', () => {
    expect(values([], 0)).toMatchObject({
      'Vehículos que cruzaron': 0, 'Personas detectadas': 0, 'velocidad media vehicular (km/h)': '—',
    })
    expect(values([person], 55)).toMatchObject({
      'Vehículos que cruzaron': 0, 'Personas detectadas': 1, 'velocidad media vehicular (km/h)': '—', 'vehículos con velocidad estimada': 0,
    })
    expect(summarizeTraffic([person], 55).note).toBe('Son cruces detectados, no un conteo de personas únicas.')
    expect(summarizeTraffic([vehicle], 55).note).toBeUndefined()
  })

  it('exports each event with its group while retaining direction, scale, and status', () => {
    expect(trafficCsv([vehicle, person, bicycle], '55', 'parcial').split('\n')).toEqual([
      'tiempo_s,clase,sentido,velocidad_kmh,px_per_m,estado,grupo',
      '2.00,moto,+1,24.0,55,parcial,vehiculo',
      '2.00,persona,+1,80.0,55,parcial,persona_detectada',
      '3.00,bicicleta,-1,,55,parcial,vehiculo',
    ])
    expect(trafficCsv([], '', 'completo')).toBe('tiempo_s,clase,sentido,velocidad_kmh,px_per_m,estado,grupo')
  })
})

describe('model decoding', () => {
  it('decodes a YOLOX cell into source pixels', () => {
    const data = new Float32Array(3549 * 85)
    const cell = 52 * 10 + 5
    data.set([0.5, 0.5, Math.log(4), Math.log(2), 0.9], cell * 85)
    data[cell * 85 + 5 + 2] = 1
    const [found] = decodeYolox(data, 416, 0.5, 0.5)
    expect(found.classId).toBe(2)
    ;[56, 152, 64, 32].forEach((v, i) => expect([found.x, found.y, found.w, found.h][i]).toBeCloseTo(v, 4))
  })

  it('collapses CTC repeats and blanks', () => {
    const steps = [1, 1, 0, 1, 2]
    const logits = new Float32Array(steps.length * 3)
    steps.forEach((c, t) => (logits[t * 3 + c] = 1))
    expect(ctcDecode(logits, steps.length, ['', 'a', 'b']).text).toBe('aab')
  })

  it('boxes text regions', () => {
    const prob = new Float32Array(64 * 64)
    for (let y = 10; y < 20; y++) for (let x = 8; x < 40; x++) prob[y * 64 + x] = 0.9
    expect(textRegions(prob, 64, 64)).toHaveLength(1)
  })

  it('tokenises with CLIP special tokens', () => {
    const tokenizer = new ClipTokenizer({ 'a</w>': 320, 'dog</w>': 1929 }, '#version\nd o\ndo g</w>\n')
    const { ids, eot } = tokenizer.encode('A dog')
    expect(ids.slice(0, 4)).toEqual([49406, 320, 1929, 49407])
    expect(ids).toHaveLength(77)
    expect(eot).toBe(3)
  })

  it('reads half floats', () => {
    expect([...float16ToFloat32(new Uint8Array([0x00, 0x3c, 0x00, 0xc0]))]).toEqual([1, -2])
  })
})

describe('audio', () => {
  it('produces the feature shapes the models expect', () => {
    const tone = Float32Array.from({ length: 16000 }, (_, i) => Math.sin(i / 3) * 0.5)
    expect(whisperMel(tone)).toHaveLength(80 * 3000)
    const fbank = kaldiFbank(tone)
    expect(fbank).toHaveLength(500 * 80)
    expect(fbank.every(Number.isFinite)).toBe(true)
  })

  it('splits voice activity into segments', () => {
    const probs = [...Array(20).fill(0.9), ...Array(30).fill(0), ...Array(20).fill(0.9)]
    expect(segmentsFromProbabilities(probs, 0.032)).toHaveLength(2)
  })

  it('groups embeddings by speaker', () => {
    const v = (...n: number[]) => normalize(Float32Array.from(n))
    const voices = [v(1, 0), v(0, 1), v(0.95, 0.1), v(0.1, 0.95)]
    expect(clusterSpeakers(voices)).toEqual([0, 1, 0, 1])
    expect(clusterSpeakers(voices, 0.7, 1)).toEqual([0, 0, 0, 0])
  })
})

describe('calculations', () => {
  it('requires a positive integer capacity, a finite nonnegative price, and positive units per square meter', () => {
    expect([1, 5, 0, -1, 1.5, NaN, Infinity].map(isValidCapacity)).toEqual([true, true, false, false, false, false, false])
    expect([0, 2.5, -1, NaN, Infinity].map(isValidUnitPrice)).toEqual([true, true, false, false, false])
    expect([1, 2.5, 0, -1, NaN, Infinity].map(isValidUnitsPerSquareMeter)).toEqual([true, true, false, false, false, false])
  })

  it('calibrates two distinct points with a finite positive length only', () => {
    const start = { x: 0, y: 0 }
    const points = [start, { x: 100, y: 0 }]
    expect(measurementScale(points, 2)).toBe(50)
    expect(measurementScale([], 2)).toBeNull()
    expect(measurementScale([start, start], 2)).toBeNull()
    for (const length of [0, -1, NaN, Infinity]) {
      expect(isValidReferenceLength(length)).toBe(false)
      expect(measurementScale(points, length)).toBeNull()
    }
  })

  it('rejects crossing, overlapping and repeated polygon edges', () => {
    const a = { x: 0, y: 0 }
    const b = { x: 10, y: 0 }
    const c = { x: 10, y: 10 }
    const d = { x: 0, y: 10 }
    expect(isSelfIntersecting([])).toBe(false)
    expect(isSelfIntersecting([a, b, c, d])).toBe(false)
    expect(isSelfIntersecting([a, { x: 5, y: 0 }, b, c, d])).toBe(false)
    expect(isSelfIntersecting([a, c, b, d])).toBe(true)
    expect(isSelfIntersecting([a, b, { x: 2, y: 0 }, d])).toBe(true)
    expect(isSelfIntersecting([a, b, a, d])).toBe(true)
    expect(isSelfIntersecting([a, b, b, d])).toBe(true)
  })

  it('computes joint angles and repetitions', () => {
    expect(angle({ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 1 })).toBeCloseTo(90)
    const count = repCounter()
    expect([170, 90, 170, 90, 170].map(count).at(-1)).toBe(2)
  })

  it('reads amounts and suggests a waste bin', () => {
    expect(extractAmounts(['Cemento 32.500', 'IVA 3,50', 'NIT 900.123.456-7'])).toEqual([32500, 3.5])
    expect(findTotal(['Arena 85.000', 'TOTAL', '117.500', 'Recibido 200.000'])).toBe(117500)
    expect(findTotal(['1.200', '3.400'])).toBe(3400)
    expect(findPlates(['NIT 900.123.456-7', 'Placa entrega:ABC 123', 'XYZ-45D', 'Cemento 50kg'])).toEqual(['ABC 123', 'XYZ-45D'])
    expect(wasteBin('water bottle')).toMatch(/Reciclable/)
    expect(wasteBin('banana')).toMatch(/Orgánico/)
  })

  it('does not infer compostability from non-food labels or fragments of food words', () => {
    for (const label of ['', 'plate', 'plate rack', 'sea cucumber', 'orange shirt', 'computer mouse', 'paintbrush']) {
      expect(wasteBin(label)).not.toMatch(/Orgánico/)
    }
    expect(wasteBin('  Pizza ')).toMatch(/Orgánico/)
    expect(wasteBin('meat loaf')).toMatch(/Orgánico/)
    expect(wasteBin('computer mouse')).toMatch(/electrónico/)
    expect(wasteBin('syringe')).toMatch(/Peligroso/)
    expect(wasteBin('plate')).toMatch(/revisa manualmente/)
  })
})

describe('speaker labels', () => {
  it('lets short clips join a speaker instead of creating one', () => {
    const a = new Float32Array([1, 0, 0])
    const b = new Float32Array([0, 1, 0])
    const noise = new Float32Array([0.1, 0.2, 0.97])
    expect(labelSpeakers([noise, a, b, a], [1, 5, 6, 4])).toEqual([0, 1, 0, 1])
  })

  it('recognises noise tags', () => {
    expect(isNoiseTag('[Cough]')).toBe(true)
    expect(isNoiseTag(' (music) ')).toBe(true)
    expect(isNoiseTag('Yes [laughs] indeed')).toBe(false)
  })
})

describe('generation guard', () => {
  it('detects a model stuck repeating a sentence', () => {
    expect(isLooping('La capital es París. '.repeat(4))).toBe(true)
    expect(isLooping('1. Casco\n2. Guantes\n3. Botas\n4. Gafas\n5. Arnés y línea de vida certificada.')).toBe(false)
  })
})

describe('error and progress formatting', () => {
  it.each([
    new DOMException('', 'NotFoundError'),
    { name: 'DevicesNotFoundError' },
    new Error('Requested device not found'),
    'No camera detected',
  ])('offers to upload media when the camera is missing (%s)', (error) => {
    expect(cameraErrorMessage(error)).toBe('No se encontró ninguna cámara disponible. Puedes cargar una foto o un video para analizar.')
  })

  it.each(['NotAllowedError', 'PermissionDeniedError'])('explains how to proceed when access is denied (%s)', (name) => {
    expect(cameraErrorMessage(new DOMException('', name))).toBe('Permiso de cámara denegado. Autoriza el acceso o carga una foto o un video para analizar.')
  })

  it('preserves details for other camera failures', () => {
    expect(cameraErrorMessage(new Error('Unexpected error'))).toBe('No se pudo abrir la cámara: Unexpected error')
  })

  it('translates common LLM initialization failures into actionable messages', () => {
    expect(formatLlmError(new Error('No GPU adapter found.'))).toMatch(/WebGPU/i)
    expect(formatLlmError(new Error('WebGPU out of memory'), 'Gemma 4 E2B')).toMatch(/memoria.*Gemma 4 E2B/i)
    const downloadMsg = formatLlmError(new TypeError('Failed to fetch'), 'Qwen3 0.6B')
    expect(downloadMsg).toMatch(/No se pudo descargar Qwen3 0\.6B.*Tu mensaje se conservó.*Reintentar/i)
    // Calling formatLlmError a second time (e.g. in ChatWorkspace after loadEngine wraps it) must preserve the download message.
    expect(formatLlmError(new Error(downloadMsg, { cause: new TypeError('Failed to fetch') }), 'Qwen3 0.6B')).toBe(downloadMsg)
    expect(formatLlmError(new Error('net::ERR_BLOCKED_BY_CLIENT'), 'Gemma 4 E2B')).toMatch(/No se pudo descargar Gemma 4 E2B.*Reintentar/i)
    expect(formatLlmError(new Error('Token id -1 is out of range. Vocab size is 262144'), 'Gemma 4 E2B')).toMatch(/error interno de generación.*Reintentar.*Nueva conversación/i)
    expect(formatLlmError(new Error('Unexpected error'), 'Qwen3 0.6B')).toMatch(/No se pudo completar.*Tu mensaje se conservó.*Reintentar/i)
  })

  it('formats model download progress with and without total bytes', () => {
    expect(formatProgressText({ label: 'Whisper Tiny', loaded: 20_500_000, total: 41_000_000 })).toBe('Descargando Whisper Tiny · 21 / 41 MB (50%)')
    expect(formatProgressText({ label: 'Silero VAD', loaded: 1_500_000, total: 0 })).toBe('Descargando Silero VAD · 1.5 MB')
  })

  it('builds strict target-language translation prompts without adding details', () => {
    const sys = buildTranslationSystem('You are a professional translator.', 'portugués')
    expect(sys).toContain('Portuguese (português)')
    expect(sys).toMatch(/never mix languages/i)
    expect(sys).toMatch(/AM\/PM/i)
    const prompt = buildTranslationPrompt('Hola Ana, sale mañana.', 'portugués')
    expect(prompt).toContain('Portuguese (português)')
    expect(prompt).toContain('Hola Ana, sale mañana.')
  })

  it('formats microphone errors in Spanish and explains the upload fallback', () => {
    expect(formatMicError(new Error('Requested device not found'))).toMatch(/No se encontró ningún micrófono.*subir un archivo de audio o video/i)
    expect(formatMicError(new Error('Permission denied'))).toMatch(/no tiene permiso.*sube un archivo de audio o video/i)
    expect(formatMicError(new Error('TrackStartError: in use'))).toMatch(/ocupado.*sube un archivo de audio o video/i)
  })
})

describe('LLM engine lifecycle', () => {
  it('waits for in-flight conversation close before closing previous engine and creating the next one', async () => {
    const events: string[] = []
    let finishConvClose!: () => void
    const convClosed = new Promise<void>((resolve) => {
      finishConvClose = () => {
        events.push('conv:qwen:closed')
        resolve()
      }
    })
    const manager = createEngineManager(
      async (name: string) => {
        events.push(`engine:${name}:created`)
        return {
          name,
          async close() {
            events.push(`engine:${name}:closed`)
          },
        }
      },
      async () => {
        events.push('after-close')
      },
    )

    const qwenConv = await manager.openConversation('qwen', ['qwen'], async (engine) => {
      events.push(`conv:${engine.name}:created`)
      return {
        value: engine.name,
        close: async () => {
          events.push('conv:qwen:closing')
          await convClosed
        },
      }
    })

    // Fire-and-forget close followed immediately by switching from Qwen3 to Gemma.
    void qwenConv.close()
    const gemmaConvPromise = manager.openConversation('gemma', ['gemma'], async (engine) => {
      events.push(`conv:${engine.name}:created`)
      return { value: engine.name, close: async () => { events.push('conv:gemma:closed') } }
    })

    await Promise.resolve()
    // Engine must NOT close while its conversation is still closing.
    expect(events).toEqual(['engine:qwen:created', 'conv:qwen:created', 'conv:qwen:closing'])

    finishConvClose()
    const gemmaConv = await gemmaConvPromise
    expect(gemmaConv.value).toBe('gemma')
    expect(events).toEqual([
      'engine:qwen:created',
      'conv:qwen:created',
      'conv:qwen:closing',
      'conv:qwen:closed',
      'engine:qwen:closed',
      'after-close',
      'engine:gemma:created',
      'conv:gemma:created',
    ])
  })

  it('closes unclosed conversations before closing the engine on release or model switch', async () => {
    const events: string[] = []
    const manager = createEngineManager(
      async (name: string) => ({
        name,
        async close() {
          events.push(`engine:${name}:closed`)
        },
      }),
      async () => {},
    )

    await manager.openConversation('qwen', ['qwen'], async () => ({
      value: 'qwen-conv',
      close: async () => {
        events.push('conv:qwen:closed')
      },
    }))

    await manager.release()
    expect(events).toEqual(['conv:qwen:closed', 'engine:qwen:closed'])
  })

  it('serializes release behind an in-flight conversation creation', async () => {
    const events: string[] = []
    let finishCreate!: () => void
    const createReady = new Promise<void>((resolve) => { finishCreate = resolve })
    const manager = createEngineManager(
      async (name: string) => ({
        name,
        async close() {
          events.push(`engine:${name}:closed`)
        },
      }),
      async () => {},
    )

    const opening = manager.openConversation('qwen', ['qwen'], async () => {
      events.push('conv:qwen:creating')
      await createReady
      events.push('conv:qwen:created')
      return {
        value: 'qwen-conv',
        close: async () => {
          events.push('conv:qwen:closed')
        },
      }
    })
    const releasing = manager.release()

    await Promise.resolve()
    finishCreate()
    await Promise.all([opening, releasing])
    expect(events).toEqual(['conv:qwen:creating', 'conv:qwen:created', 'conv:qwen:closed', 'engine:qwen:closed'])
  })

  it('formats WebGPU device loss into an actionable Spanish message', () => {
    expect(formatLlmError(new Error('WebGPU device was lost (reason: unknown)'), 'Gemma 4 E2B')).toMatch(/perdió el dispositivo WebGPU.*Gemma 4 E2B/i)
  })

  it('preserves native model sampler metadata for Gemma compatibility', () => {
    const config = buildConversationConfig('System prompt')
    expect(config).toEqual({
      systemMessage: 'System prompt',
      thinkingConfig: { enableThinking: false, thinkingTokenBudget: 0 },
      sessionConfig: { maxOutputTokens: 1024 },
    })
    expect('samplerConfig' in config).toBe(false)
  })
})

describe('FormattedText parser', () => {
  it('parses bold, italic, and inline code without leaving literal asterisks', () => {
    expect(parseInline('Revisa **cláusula 4**, *urgente* y `art. 12`.')).toEqual([
      { kind: 'text', text: 'Revisa ' },
      { kind: 'bold', text: 'cláusula 4' },
      { kind: 'text', text: ', ' },
      { kind: 'italic', text: 'urgente' },
      { kind: 'text', text: ' y ' },
      { kind: 'code', text: 'art. 12' },
      { kind: 'text', text: '.' },
    ])
  })

  it('parses headings, lists, and tables while keeping HTML and remote image syntax as plain text', () => {
    const sample = [
      '## Resumen',
      '- **Punto 1**: verificar plazo',
      '- <script>alert(1)</script> y ![foto](https://example.com/a.png)',
      '',
      '| Item | Estado |',
      '| --- | --- |',
      '| Entrega | **OK** |',
    ].join('\n')
    const blocks = parseBlocks(sample)
    expect(blocks).toEqual([
      { kind: 'heading', level: 2, text: 'Resumen' },
      {
        kind: 'ul',
        items: [
          '**Punto 1**: verificar plazo',
          '<script>alert(1)</script> y ![foto](https://example.com/a.png)',
        ],
      },
      {
        kind: 'table',
        headers: ['Item', 'Estado'],
        rows: [['Entrega', '**OK**']],
      },
    ])
    expect(parseInline('<script>alert(1)</script> ![foto](https://example.com/a.png)')).toEqual([
      { kind: 'text', text: '<script>alert(1)</script> ![foto](https://example.com/a.png)' },
    ])
  })

  it('renders theme-agnostic currentColor classes with no hardcoded dark/light colors and no raw HTML execution', () => {
    const html = renderToStaticMarkup(
      createElement(FormattedText, {
        text: [
          '### Tarjeta 1',
          'Según el plan local, el límite de entrega es **10:00** y la salida es **08:40**.',
          '- **Pregunta:** ¿Qué ocurre con `H2O`?',
          '- <script>alert(1)</script> ![x](https://evil.example/a.png)',
          '',
          '| Concepto | Valor |',
          '| --- | --- |',
          '| Límite | **10:00** |',
        ].join('\n'),
      }),
    )
    expect(html).toContain('<strong')
    expect(html).toContain('10:00')
    expect(html).toContain('<table')
    expect(html).not.toMatch(/\b(?:text|bg|border|divide)-(?:slate|neutral|gray|zinc|stone|white|black|cyan)-/)
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<img')
  })
})
