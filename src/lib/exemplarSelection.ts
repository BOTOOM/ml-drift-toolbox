import type { Point } from './geometry'

export { canDraw as canDragExemplar } from './canvasGesture'

export function isExemplarDrag(start: Point, end: Point): boolean {
  return Math.hypot(end.x - start.x, end.y - start.y) >= 4
}

export function isExemplarBox([a, b]: [Point, Point]): boolean {
  return b.x - a.x >= 8 && b.y - a.y >= 8
}
