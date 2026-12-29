import type { VisionTask } from '../tools/catalog'

export type DrawTarget = 'line' | 'zone' | 'exemplar'

export function drawTarget(task: VisionTask): DrawTarget | null {
  if (task.type === 'exemplar') return 'exemplar'
  if (task.type !== 'detect') return null
  if (task.line) return 'line'
  return task.zone === 'inside' ? 'zone' : null
}

export function canDraw(pointerType: string, touchArmed: boolean): boolean {
  return pointerType !== 'touch' || touchArmed
}
