import { assetUrl } from '../engines/runtime'
import { context, makeCanvas } from '../lib/image'
import type { Sample } from '../tools/catalog'

const FILES: Record<Exclude<Sample, 'documento'>, string> = {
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
