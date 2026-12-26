/** Greedy CTC decoding: index 0 is blank and repeated indices collapse. */
export function ctcDecode(logits: Float32Array, steps: number, chars: string[]): { text: string; confidence: number } {
  const size = logits.length / steps
  let text = ''
  let previous = 0
  let sum = 0
  let count = 0
  for (let t = 0; t < steps; t++) {
    let best = 0
    for (let c = 1; c < size; c++) if (logits[t * size + c] > logits[t * size + best]) best = c
    if (best !== 0 && best !== previous) {
      text += chars[best] ?? ''
      sum += logits[t * size + best]
      count++
    }
    previous = best
  }
  return { text, confidence: count ? sum / count : 0 }
}

/** Connected regions of a probability map, as padded boxes. */
export function textRegions(prob: Float32Array, width: number, height: number, threshold = 0.3, minScore = 0.5) {
  const seen = new Uint8Array(prob.length)
  const boxes: { x: number; y: number; w: number; h: number }[] = []
  const stack: number[] = []
  for (let start = 0; start < prob.length; start++) {
    if (seen[start] || prob[start] < threshold) continue
    let x0 = width, y0 = height, x1 = 0, y1 = 0, sum = 0, n = 0
    stack.push(start)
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
      n++
      for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
        if (j >= 0 && j < prob.length && !seen[j] && prob[j] >= threshold) {
          seen[j] = 1
          stack.push(j)
        }
      }
    }
    const w = x1 - x0 + 1
    const h = y1 - y0 + 1
    if (w < 6 || h < 6 || sum / n < minScore) continue
    const pad = Math.min(24, Math.max(2, 0.35 * Math.min(w, h)))
    boxes.push({ x: x0 - pad, y: y0 - pad, w: w + 2 * pad, h: h + 2 * pad })
  }
  return boxes.sort((a, b) => (Math.abs(a.y - b.y) < Math.min(a.h, b.h) / 2 ? a.x - b.x : a.y - b.y))
}
