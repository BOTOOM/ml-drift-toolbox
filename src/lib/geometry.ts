export interface Point {
  x: number
  y: number
}

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

export interface Detection extends Box {
  score: number
  classId: number
}

export function iou(a: Box, b: Box): number {
  const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x))
  const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
  const inter = x * y
  const union = a.w * a.h + b.w * b.h - inter
  return union > 0 ? inter / union : 0
}

export function nms<T extends Box & { score: number; classId?: number }>(items: T[], threshold: number): T[] {
  const sorted = [...items].sort((a, b) => b.score - a.score)
  const kept: T[] = []
  for (const item of sorted) {
    if (!kept.some((k) => k.classId === item.classId && iou(k, item) > threshold)) kept.push(item)
  }
  return kept
}

export function pointInPolygon(p: Point, polygon: Point[]): boolean {
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]
    const b = polygon[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

export function clampPoint(point: Point, width: number, height: number): Point {
  return { x: Math.max(0, Math.min(width, point.x)), y: Math.max(0, Math.min(height, point.y)) }
}

export function placeLabel(size: { width: number; height: number }, preferred: Box, occupied: Box[]): Box | null {
  const { w, h } = preferred
  const maxX = size.width - w
  const maxY = size.height - h
  if (maxX < 0 || maxY < 0) return null
  const clamped = clampPoint(preferred, maxX, maxY)
  const preferredRect = { ...clamped, w, h }
  if (!occupied.some((box) => iou(box, preferredRect) > 0)) return preferredRect
  const xs = new Set([clamped.x, 0, maxX, ...occupied.flatMap((box) => [box.x - w, box.x + box.w])])
  const ys = new Set([clamped.y, 0, maxY, ...occupied.flatMap((box) => [box.y - h, box.y + box.h])])
  let best: Box | null = null
  let bestDistance = Infinity
  for (const x of xs) {
    if (x < 0 || x > maxX) continue
    for (const y of ys) {
      if (y < 0 || y > maxY) continue
      const offset = Math.abs(clamped.x - x) + Math.abs(clamped.y - y)
      if (offset >= bestDistance) continue
      const candidate = { x, y, w, h }
      if (occupied.some((box) => iou(box, candidate) > 0)) continue
      best = candidate
      bestDistance = offset
    }
  }
  return best
}

export const lineSide = (a: Point, b: Point, p: Point) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)

function segmentsIntersect(a: Point, b: Point, c: Point, d: Point): boolean {
  const onSegment = (p: Point, q: Point, r: Point) =>
    r.x >= Math.min(p.x, q.x) && r.x <= Math.max(p.x, q.x) && r.y >= Math.min(p.y, q.y) && r.y <= Math.max(p.y, q.y)
  const abC = lineSide(a, b, c)
  const abD = lineSide(a, b, d)
  const cdA = lineSide(c, d, a)
  const cdB = lineSide(c, d, b)
  if (abC === 0 && onSegment(a, b, c) || abD === 0 && onSegment(a, b, d) ||
      cdA === 0 && onSegment(c, d, a) || cdB === 0 && onSegment(c, d, b)) return true
  return abC * abD < 0 && cdA * cdB < 0
}

export function isSelfIntersecting(points: Point[]): boolean {
  const n = points.length
  if (n < 3) return false
  for (let i = 0; i < n; i++) {
    const a = points[i]
    const b = points[(i + 1) % n]
    const c = points[(i + 2) % n]
    if (distance(a, b) === 0 || (lineSide(a, b, c) === 0 && (a.x - b.x) * (c.x - b.x) + (a.y - b.y) * (c.y - b.y) > 0)) return true
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue
      if (segmentsIntersect(a, b, points[j], points[(j + 1) % n])) return true
    }
  }
  return false
}

/** Returns the destination side when p→q crosses the counting segment a–b. */
export function crossing(p: Point, q: Point, a: Point, b: Point): number {
  const before = Math.sign(lineSide(a, b, p))
  const after = Math.sign(lineSide(a, b, q))
  if (!before || !after || before === after) return 0
  const start = Math.sign(lineSide(p, q, a))
  const end = Math.sign(lineSide(p, q, b))
  return start && start === end ? 0 : after
}
