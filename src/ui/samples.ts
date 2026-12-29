import { assetUrl } from '../engines/runtime'
import type { Point } from '../lib/geometry'
import { context, makeCanvas } from '../lib/image'
import type { Sample } from '../tools/catalog'

const FILES: Record<Exclude<Sample, 'documento'>, string> = {
  ganado: 'ganado.jpg',
  portada: 'portada.jpg',
  semillero: 'semillero.png',
  siembra: 'siembra.png',
  bultos: 'bultos.png',
  guia: 'guia.png',
  inventario: 'inventario.png',
  lectura: 'lectura.png',
  historia: 'historia.png',
  gente: 'gente.jpg',
  obra: 'obra.jpg',
  ladrillos: 'ladrillos.jpg',
  perro: 'perro.jpg',
  persona: 'persona.jpg',
  planta: 'planta.jpg',
  grieta: 'grieta.jpg',
  comida: 'comida.jpg',
  trafico: 'trafico.webm',
  conversacion: 'conversacion.mp3',
  cocinaPedido: 'cocina-pedido.mp3',
  dictadoNota: 'dictado-nota.mp3',
  audienciaReunion: 'audiencia-reunion.mp3',
  sonidosEntorno: 'sonidos-entorno.mp3',
}

function sampleReceipt(): string {
  const canvas = makeCanvas(720, 640)
  const ctx = context(canvas)
  ctx.fillStyle = '#f8fafc'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#0f172a'
  ctx.font = 'bold 38px monospace'
  ctx.fillText('FERRETERIA EL MAESTRO', 70, 80)
  ctx.font = '28px monospace'
  ;['NIT 900.123.456-7', 'Cemento x 50kg        32.500', 'Ladrillo x 100       120.000', 'Varilla 1/2 pulgada   28.900', 'Arena 1 m3            85.000', 'TOTAL                266.400', 'Placa entrega: ABC 123', 'Gracias por su compra'].forEach(
    (line, i) => ctx.fillText(line, 70, 160 + i * 56),
  )
  return canvas.toDataURL('image/png')
}

export const sampleUrl = async (sample: Sample) => (sample === 'documento' ? sampleReceipt() : assetUrl(`samples/${FILES[sample]}`))

type Segment = [Point, Point]

export interface PhotoPreset {
  exemplar?: Segment
  zone?: Segment
  reference?: Segment
  measure?: Segment
  area?: Point[]
  referenceMeters?: number
  threshold?: number
}

export interface PhotoSample {
  id: string
  label: string
  note: string
  url: () => string
  preset?: PhotoPreset
}

const segment = (x1: number, y1: number, x2: number, y2: number): Segment => [{ x: x1, y: y1 }, { x: x2, y: y2 }]
const renderedPoint = ([x, y]: [number, number]): Point => ({ x: x / 800, y: y / 520 })
const renderedSegment = (a: [number, number], b: [number, number]): Segment => [renderedPoint(a), renderedPoint(b)]

function photo<T extends string>(id: T, file: string, label: string, note: string, preset?: PhotoPreset): PhotoSample & { id: T } {
  return { id, label, note, url: () => assetUrl(`samples/${file}`), preset }
}

export const PHOTO_SAMPLES = {
  bloques: photo('bloques', 'bloques-frontal.webp', 'Bloques de frente', 'Escena ilustrada: hay 9 bloques separados, a la misma escala.', {
    exemplar: renderedSegment([113, 60], [269, 145]), threshold: 0.86,
  }),
  muro: photo('muro', FILES.ladrillos, 'Muro de ladrillos', 'Reto: las juntas y la perspectiva pueden producir coincidencias parciales. La foto no tiene una escala verificada.', {
    exemplar: segment(0.433, 0.342, 0.512, 0.377), threshold: 0.8,
  }),
  arandelas: photo('arandelas', 'bandeja-arandelas.webp', 'Arandelas y tornillos', 'Escena ilustrada: hay 6 arandelas. Los tornillos son distractores.', {
    exemplar: renderedSegment([102, 108], [182, 187]), threshold: 0.88,
  }),
  galletas: photo('galletas', 'bandeja-galletas.webp', 'Galletas en bandeja', 'Escena ilustrada: hay 6 galletas enteras, separadas entre sí.', {
    exemplar: renderedSegment([113, 94], [220, 201]), threshold: 0.88,
  }),
  comida: photo('comida', FILES.comida, 'Plato de korma', 'Reto: los ingredientes se tocan y no forman porciones del mismo tamaño. Prueba con un fragmento aislado.'),
  regla: photo('regla', 'placa-regla.webp', 'Placa junto a una regla', 'Escena ilustrada: la referencia mide 10 cm. La placa mide 15 × 10 cm (150 cm²).', {
    reference: renderedSegment([120, 132], [320, 132]), referenceMeters: 0.1,
    measure: renderedSegment([350, 210], [650, 210]),
    area: [[350, 210], [650, 210], [650, 410], [350, 410]].map(([x, y]) => renderedPoint([x, y])),
  }),
  baldosas: photo('baldosas', 'reticula-baldosas.webp', 'Retícula de baldosas', 'Escena ilustrada: cada baldosa mide 30 × 30 cm. El grupo de cuatro baldosas del centro ocupa 0,36 m².', {
    reference: renderedSegment([40, 20], [160, 20]), referenceMeters: 0.3,
    area: [[280, 140], [520, 140], [520, 380], [280, 380]].map(([x, y]) => renderedPoint([x, y])),
  }),
  calle: photo('calle', FILES.gente, 'Peatones en la calle', 'Observa cómo influyen la distancia y las oclusiones en las detecciones.'),
  obra: photo('obra', FILES.obra, 'Trabajadores en obra', 'Dos trabajadores ocupan una parte de la escena; el fondo contiene maquinaria.'),
  perro: photo('perro', FILES.perro, 'Perro en el césped', 'Prueba con un solo sujeto, separado del fondo.'),
  'zona-obra': photo('zona-obra', FILES.obra, 'Zona junto a maquinaria', 'El recuadro abarca los pies de uno de los trabajadores. En una foto se mide la ocupación, no las entradas.', {
    zone: segment(0.12, 0.68, 0.34, 0.99),
  }),
  'zona-calle': photo('zona-calle', FILES.gente, 'Zona de la acera', 'El recuadro abarca parte de la acera. Muévelo para comparar la ocupación.', {
    zone: segment(0.335, 0.49, 0.77, 0.75),
  }),
}

export type PhotoSampleId = keyof typeof PHOTO_SAMPLES

export interface VisionExample {
  id: string
  label: string
  kind: 'video' | 'image'
  url: string
  defaultLine?: [number, number, number, number]
  scalePxPerM?: number
}

export function visionExamples(toolId: string): VisionExample[] {
  if (toolId !== 'trafico' && toolId !== 'aforo') return []
  const crossing: VisionExample = {
    id: 'paso-peatonal',
    label: 'Paso peatonal diagonal',
    kind: 'video',
    url: assetUrl('samples/paso-peatonal.webm'),
    defaultLine: [0.39, 0.8, 0.94, 0.72],
  }
  if (toolId === 'aforo') {
    return [
      { id: 'gente', label: 'Personas en la calle (foto)', kind: 'image', url: assetUrl('samples/gente.jpg') },
      crossing,
    ]
  }
  return [
    { id: 'trafico', label: 'Avenida urbana mixta', kind: 'video', url: assetUrl('samples/trafico.webm'), defaultLine: [0.08, 0.71, 0.96, 0.71] },
    { id: 'trafico-motos', label: 'Intersección con motos', kind: 'video', url: assetUrl('samples/trafico-motos.webm'), defaultLine: [0.06, 0.69, 0.94, 0.76] },
    crossing,
  ]
}
