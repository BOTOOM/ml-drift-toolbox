import { distance, type Point } from './geometry'

/** Interior angle at b, in degrees. */
export function angle(a: Point, b: Point, c: Point): number {
  const d = Math.abs(Math.atan2(a.y - b.y, a.x - b.x) - Math.atan2(c.y - b.y, c.x - b.x)) * (180 / Math.PI)
  return d > 180 ? 360 - d : d
}

export function polygonArea(points: Point[]): number {
  return Math.abs(points.reduce((sum, p, i) => sum + p.x * points[(i + 1) % points.length].y - points[(i + 1) % points.length].x * p.y, 0)) / 2
}

export const isValidCapacity = (value: number) => Number.isInteger(value) && value >= 1
export const isValidUnitPrice = (value: number) => Number.isFinite(value) && value >= 0
export const isValidUnitsPerSquareMeter = (value: number) => Number.isFinite(value) && value > 0
export const isValidReferenceLength = (value: number) => Number.isFinite(value) && value > 0

export function measurementScale(reference: Point[], meters: number): number | null {
  if (reference.length !== 2 || !isValidReferenceLength(meters)) return null
  const scale = distance(reference[0], reference[1]) / meters
  return Number.isFinite(scale) && scale > 0 ? scale : null
}

function formatMeasurement(value: number, unit: string) {
  return `${value.toLocaleString('es-ES', { maximumFractionDigits: value < 0.01 ? 4 : 2 })} ${unit}`
}

export function formatMeasuredDistance(meters: number): string {
  if (meters >= 1) return formatMeasurement(meters, 'm')
  return meters >= 0.01 ? formatMeasurement(meters * 100, 'cm') : formatMeasurement(meters * 1000, 'mm')
}

export function formatMeasuredArea(squareMeters: number): string {
  if (squareMeters >= 0.1) return formatMeasurement(squareMeters, 'm²')
  return squareMeters >= 0.0001 ? formatMeasurement(squareMeters * 10_000, 'cm²') : formatMeasurement(squareMeters * 1_000_000, 'mm²')
}
/** Counts a repetition each time the joint angle goes below `down` and back above `up`. */
export function repCounter(down = 100, up = 160) {
  let low = false
  let reps = 0
  return (degrees: number) => {
    if (degrees < down) low = true
    else if (degrees > up && low) {
      low = false
      reps++
    }
    return reps
  }
}

/** Adds up money-like amounts ("$ 12.500", "3,50") found in OCR lines. */
export function extractAmounts(lines: string[]): number[] {
  const amounts: number[] = []
  for (const line of lines) {
    for (const match of line.matchAll(/(?<![\d.,-])(?:\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+[.,]\d{2})(?![\d-]|[.,]\d)/g)) {
      const raw = match[0]
      const decimals = /[.,](\d{1,2})$/.exec(raw)
      const integer = (decimals ? raw.slice(0, decimals.index) : raw).replace(/[.,]/g, '')
      amounts.push(Number(`${integer}.${decimals?.[1] ?? '0'}`))
    }
  }
  return amounts
}

/** The amount printed on the "total" line, or on the line right after it; otherwise the largest one. */
export const findPlates = (lines: string[]): string[] =>
  lines.flatMap((line) => line.match(/(?<![A-Z0-9])[A-Z]{3}[\s·-]?(?:\d{3}|\d{2}[A-Z])(?![A-Z0-9]|[.,-]\d)/g) ?? [])

export function findTotal(lines: string[]): number | null {
  const index = lines.findIndex((line) => /\btotal\b/i.test(line))
  if (index >= 0) {
    const [amount] = extractAmounts(lines.slice(index, index + 2))
    if (amount !== undefined) return amount
  }
  const amounts = extractAmounts(lines)
  return amounts.length ? Math.max(...amounts) : null
}

/** True when a generated text ends in the same chunk repeated over and over, as small models do. */
export function isLooping(text: string, times = 4, minChunk = 12, maxChunk = 200): boolean {
  for (let size = minChunk; size <= maxChunk && size * times <= text.length; size++) {
    const tail = text.slice(-size)
    let n = 1
    while (n < times && text.slice(-size * (n + 1), -size * n) === tail) n++
    if (n === times) return true
  }
  return false
}

const BINS: [RegExp, string][] = [
  [/\b(?:syringe|pill|lighter|paint|oil|spray|chemical)\b/i, 'Peligroso (entrega especial)'],
  [/\b(?:computer|phone|mouse|keyboard|screen|monitor|television|remote|radio|ipod|battery|modem|printer)\b/i, 'Residuo electrónico (punto de recolección)'],
  [/\b(?:bottle|can|carton|packet|plastic|wrapper|bag|box|envelope|paper|newspaper|book|jar|glass)\b/i, 'Reciclable (papel, vidrio, plástico o metal limpios)'],
  [/^(?:banana|orange|(?:granny smith|apple)|lemon|pineapple|strawberry|fig|mushroom|broccoli|cucumber|(?:bell )?pepper|(?:head )?cabbage|cauliflower|zucchini|(?:acorn |butternut |spaghetti )?squash|corn|bread|pizza|burrito|meat loaf|(?:consomme|soup)|salad|guacamole|potpie)$/i, 'Orgánico (compostable)'],
]

export function wasteBin(label: string): string {
  return BINS.find(([pattern]) => pattern.test(label.trim()))?.[1] ?? 'Sin sugerencia; revisa manualmente'
}
