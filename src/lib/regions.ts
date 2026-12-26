import type { Box } from './geometry'

export interface Region extends Box {
  score: number
  area: number
}

/** Connected components above `threshold` in a probability map. */
export function findRegions(prob: ArrayLike<number>, width: number, height: number, threshold: number, minArea = 30): Region[] {
  const seen = new Uint8Array(width * height)
  const regions: Region[] = []
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || prob[start] < threshold) continue
    let x0 = width, y0 = height, x1 = 0, y1 = 0, sum = 0, area = 0
    const stack = [start]
    seen[start] = 1
    while (stack.length) {
      const i = stack.pop()!
      const x = i % width
      const y = (i - x) / width
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x)
      y0 = Math.min(y0, y)
      y1 = Math.max(y1, y)
      sum += prob[i]
      area++
      for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
        if (j >= 0 && j < seen.length && !seen[j] && prob[j] >= threshold) {
          seen[j] = 1
          stack.push(j)
        }
      }
    }
    if (area >= minArea) regions.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, score: sum / area, area })
  }
  return regions.sort((a, b) => b.area - a.area)
}
