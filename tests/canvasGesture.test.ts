import { describe, expect, it } from 'vitest'
import { canDraw, drawTarget } from '../src/lib/canvasGesture'
import { TOOLS } from '../src/tools/catalog'

const targetOf = (id: string) => {
  const tool = TOOLS.find((candidate) => candidate.id === id)
  if (tool?.kind !== 'vision') throw new Error(id)
  return drawTarget(tool.task)
}

describe('canvas gestures', () => {
  it('draws with mouse and pen directly, and with touch only when armed', () => {
    expect(canDraw('mouse', false)).toBe(true)
    expect(canDraw('pen', false)).toBe(true)
    expect(canDraw('touch', false)).toBe(false)
    expect(canDraw('touch', true)).toBe(true)
  })

  it('offers an edit toggle only for tools with something to draw', () => {
    expect(targetOf('trafico')).toBe('line')
    expect(targetOf('zona')).toBe('zone')
    expect(targetOf('ladrillos')).toBe('exemplar')
    expect(targetOf('aforo')).toBeNull()
    expect(targetOf('medidor')).toBeNull()
  })
})
