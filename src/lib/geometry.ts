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

export const lineSide = (a: Point, b: Point, p: Point) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)

/** Returns the destination side when p→q crosses the counting segment a–b. */
export function crossing(p: Point, q: Point, a: Point, b: Point): number {
  const before = Math.sign(lineSide(a, b, p))
  const after = Math.sign(lineSide(a, b, q))
  if (!before || !after || before === after) return 0
  const start = Math.sign(lineSide(p, q, a))
  const end = Math.sign(lineSide(p, q, b))
  return start && start === end ? 0 : after
}
