import { describe, expect, it } from 'vitest'
import { dominantColors, greenPatches, markExposure, portraitMargins } from '../src/lib/frameAnalysis'
import { joinRows, worksheet } from '../src/lib/worksheets'
import { searchTools, toolModels, TOOLS, type ChatExample } from '../src/tools/catalog'
import { professionalExamples } from '../src/tools/professionalExamples'

describe('professional catalog', () => {
  it('provides distinct, complete prompts for each new chat', () => {
    const chats = TOOLS.filter((tool) => tool.kind === 'chat').filter((tool) => ['agro', 'foto', 'logistica', 'educacion'].includes(tool.area))
    expect(chats.map((tool) => tool.id).sort()).toEqual(Object.keys(professionalExamples).sort())
    for (const [id, examples] of Object.entries(professionalExamples)) {
      expect(new Set(examples.map((e) => e.label.trim())).size).toBeGreaterThanOrEqual(3)
      expect(new Set(examples.map((e) => e.prompt.trim())).size).toBe(examples.length)
      const chat = chats.find((tool) => tool.id === id)!
      expect(chat.starters.map((example: string | ChatExample) => typeof example === 'string' ? example : example.prompt))
        .toEqual(examples.map((e) => e.prompt))
      for (const example of examples) {
        expect(example.description.trim()).not.toBe('')
        expect(example.prompt.length).toBeGreaterThan(100)
        expect(example.prompt).not.toMatch(/:\s*$/)
      }
    }
  })

  it('matches accented professions and technical terms', () => {
    expect(searchTools('fotografia hex').map((tool) => tool.id)).toEqual(['paleta'])
    expect(searchTools('logistica sku').map((tool) => tool.id)).toEqual(['inventario'])
    expect(searchTools('agricultura semillas').map((tool) => tool.id)).toEqual(['germinacion'])
    expect(searchTools('educacion OCR')).toHaveLength(3)
  })

  it('distinguishes pixel processing from downloadable models', () => {
    expect(toolModels(searchTools('plántulas')[0])).toEqual([])
    expect(toolModels(searchTools('peso volumétrico')[0])).toEqual(['ocr'])
    expect(toolModels(searchTools('regla de los tercios')[0])).toEqual(['face'])
  })
})

describe('frame analysis', () => {
  it('separates green patches while ignoring isolated pixels for counts', () => {
    const data = new Uint8ClampedArray(10 * 5 * 4)
    for (let i = 0; i < 50; i++) {
      if (i % 10 < 2 || i % 10 >= 8 || i === 4) data.set([40, 155, 60, 255], i * 4)
    }
    const { regions, fraction } = greenPatches(data, 10, 5)
    expect(regions.map((region) => region.area)).toEqual([10, 10])
    expect(fraction).toBeCloseTo(21 / 50)
  })

  it('marks only near-black or near-white visible pixels', () => {
    const data = new Uint8ClampedArray([0, 5, 0, 255, 250, 255, 255, 255, 255, 0, 0, 255, 0, 0, 0, 0])
    expect(markExposure(data)).toEqual({ shadows: 1, highlights: 1 })
    expect([...data]).toEqual([30, 110, 255, 255, 255, 45, 70, 255, 255, 0, 0, 255, 0, 0, 0, 0])
  })

  it('averages nearby colors and ignores transparent pixels', () => {
    const colors = dominantColors(new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 0, 0, 2, 4, 255, 2, 4, 6, 255]))
    expect(colors).toEqual([{ hex: '#010305', fraction: 2 / 3 }, { hex: '#ff0000', fraction: 1 / 3 }])
  })

  it('compares foreground fractions within the outer thirds only', () => {
    expect(portraitMargins(new Uint8Array([0, 2, 4, 1, 0, 5]), 3)).toEqual({ left: 0.5, right: 1 })
  })
})

describe('OCR worksheets', () => {
  it('rejects ambiguous and impossible germination records but accepts zero sprouts', () => {
    for (const lines of [['Total: 0', 'Brotes: 0'], ['Total: 2', 'Brotes: 3'], ['Total: 10', 'Total: 20', 'Brotes: 5']]) {
      expect(worksheet('germination', lines).stats).toEqual([])
    }
    expect(worksheet('germination', ['Total: 120', 'Brotes: 96']).stats.map((s) => s.value)).toEqual(['80 %', 24])
    expect(worksheet('germination', ['Semillas: 12', 'Brotes: 0']).stats[0].value).toBe('0 %')
  })

  it('compares actual and volumetric weights only for unambiguous cm and kg readings', () => {
    const weights = (...rows: string[]) => worksheet('shipping', rows).stats.map((s) => s.value)
    expect(weights('60 × 40 x 30 cm', 'Peso: 8 kg')).toEqual(['14,4', '14,4'])
    expect(weights('10x10x10cm', '2,5 kg')).toEqual(['0,2', '2,5'])
    expect(weights('10x10x10mm', '1 kg')).toEqual([])
    expect(weights('10x10x10cm', '1 kg', '2 kg')).toEqual([])
  })

  it('aggregates repeated SKUs without dropping leading zeros or accepting a malformed row', () => {
    const rows = ['Bodega 2', 'SKU 01: 8', 'SKU 1：12', 'SKU 01: 10 uds']
    const result = worksheet('inventory', rows)
    expect(result.stats.map((s) => s.value)).toEqual([2, 30])
    expect(result.items).toContain('SKU 01: 18')
    expect(worksheet('inventory', [...rows, 'SKU 02: ?']).stats).toEqual([])
  })

  it('joins OCR fragments before ordering dates and skips headings', () => {
    const line = (text: string, y: number) => ({ text, confidence: 1, box: { x: 0, y, w: 40, h: 20 } })
    const rows = joinRows([line('Historia', 0), line('1990', 20), line('Hubble', 21), line('1957 Sputnik', 50)])
    const result = worksheet('timeline', rows)
    expect(result.text).toBe('1957 Sputnik\n1990 Hubble')
    expect(result.stats[1].value).toBe(33)
    expect(worksheet('timeline', ['1957', '1990']).stats).toEqual([])
  })

  it('times reading at two speeds', () => {
    expect(worksheet('reading', ['árbol '.repeat(101)]).stats.map((s) => s.value)).toEqual(['1:01', '0:41'])
  })

  it('keeps the student exercise separate from the numbered teacher key', () => {
    const result = worksheet('cloze', ['El aire se enfría.', 'El sol.', 'Hay nubes.'])
    expect(result.text).toBe('El aire se (1) _____.\nEl sol.\nHay (2) _____.')
    expect(result).toHaveProperty('answerKey', 'Clave:\n1. enfría\n2. nubes')
    expect(result.items.join(' ')).not.toMatch(/enfría|nubes/)
    const empty = worksheet('cloze', ['El sol.'])
    expect(empty.stats).toEqual([])
    expect(empty).not.toHaveProperty('answerKey')
  })
})
