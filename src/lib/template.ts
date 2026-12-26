import { iou, type Box } from './geometry'

export interface Gray {
  data: Float32Array
  width: number
  height: number
}

export interface Match extends Box {
  score: number
}

function centeredTemplate(data: Float32Array) {
  let sum = 0
  for (const value of data) sum += value
  const mean = sum / data.length
  let norm = 0
  const centered = data.map((value) => {
    const delta = value - mean
    norm += delta * delta
    return delta
  })
  return { centered, norm }
}

export function hasTemplateDetail(template: Gray): boolean {
  return centeredTemplate(template.data).norm > template.data.length
}

/**
 * Finds every occurrence of `template` in `image` with zero-mean normalised cross-correlation,
 * keeping matches that do not overlap.
 */
export function matchTemplate(image: Gray, template: Gray, threshold: number, step = 1, maxOverlap = 0.25): Match[] {
  const { width: tw, height: th } = template
  if (tw > image.width || th > image.height || tw < 2 || th < 2) return []
  const n = tw * th
  const { centered, norm } = centeredTemplate(template.data)
  if (norm <= n) return []

  const stride = image.width + 1
  const sum = new Float64Array(stride * (image.height + 1))
  const squares = new Float64Array(sum.length)
  for (let y = 0; y < image.height; y++) {
    let row = 0
    let rowSq = 0
    for (let x = 0; x < image.width; x++) {
      const v = image.data[y * image.width + x]
      row += v
      rowSq += v * v
      const i = (y + 1) * stride + x + 1
      sum[i] = sum[i - stride] + row
      squares[i] = squares[i - stride] + rowSq
    }
  }
  const area = (table: Float64Array, x: number, y: number) =>
    table[(y + th) * stride + x + tw] - table[y * stride + x + tw] - table[(y + th) * stride + x] + table[y * stride + x]

  const candidates: Match[] = []
  for (let y = 0; y <= image.height - th; y += step) {
    for (let x = 0; x <= image.width - tw; x += step) {
      const s = area(sum, x, y)
      const variance = area(squares, x, y) - (s * s) / n
      if (variance <= 1e-6) continue
      let dot = 0
      for (let ty = 0; ty < th; ty++) {
        const offset = (y + ty) * image.width + x
        for (let tx = 0; tx < tw; tx++) dot += image.data[offset + tx] * centered[ty * tw + tx]
      }
      const score = dot / Math.sqrt(variance * norm)
      if (score >= threshold) candidates.push({ x, y, w: tw, h: th, score })
    }
  }
  candidates.sort((a, b) => b.score - a.score)
  const kept: Match[] = []
  for (const c of candidates) if (!kept.some((k) => iou(k, c) > maxOverlap)) kept.push(c)
  return kept
}

export function gray(rgba: Uint8ClampedArray, width: number, height: number): Gray {
  const data = new Float32Array(width * height)
  for (let i = 0; i < data.length; i++) data[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]
  return { data, width, height }
}
