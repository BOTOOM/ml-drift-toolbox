import { isValidUnitPrice, isValidUnitsPerSquareMeter } from './analysis'
import { distance, type Box, type Point } from './geometry'

export interface ExemplarCorrections {
  removed: readonly number[]
  added: readonly Point[]
}

export const NO_CORRECTIONS: ExemplarCorrections = { removed: [], added: [] }
export const manualMarkRadius = (imageWidth: number) => Math.max(8, imageWidth / 55)

export function correctExemplarMatch(matches: readonly Box[], edits: ExemplarCorrections, point: Point, radius: number): ExemplarCorrections {
  const addedIndex = edits.added.findLastIndex((mark) => distance(mark, point) <= radius)
  if (addedIndex !== -1) return { ...edits, added: edits.added.filter((_, i) => i !== addedIndex) }

  let closest = Infinity
  let index = -1
  matches.forEach(({ x, y, w, h }, i) => {
    if (edits.removed.includes(i) || point.x < x || point.y < y || point.x > x + w || point.y > y + h) return
    const offset = distance(point, { x: x + w / 2, y: y + h / 2 })
    if (offset <= closest) {
      closest = offset
      index = i
    }
  })
  return index === -1
    ? { ...edits, added: [...edits.added, point] }
    : { ...edits, removed: [...edits.removed, index] }
}

export function summarizeExemplarCount(estimated: number, edits: ExemplarCorrections, unitPrice: number, unitsPerSquareMeter: number) {
  const removed = edits.removed.length
  const added = edits.added.length
  const total = estimated - removed + added
  return {
    estimated, removed, added, total,
    cost: isValidUnitPrice(unitPrice) ? total * unitPrice : null,
    area: isValidUnitsPerSquareMeter(unitsPerSquareMeter) ? total / unitsPerSquareMeter : null,
  }
}
