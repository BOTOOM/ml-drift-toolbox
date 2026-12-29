import { describe, expect, it } from 'vitest'
import { blankMaterial, materialCsv, materialError, materials, materialText } from '../src/lib/education'

describe('manual learning materials', () => {
  it.each(['rubrica', 'repaso'] as const)('ships three complete, exportable %s examples', (id) => {
    expect(materials[id]).toHaveLength(3)
    for (const example of materials[id]) {
      expect(materialError(id, example)).toBe('')
      expect(materialCsv(example).split('\r\n')).toHaveLength(example.rows.length + 1)
      for (const row of example.rows) {
        for (const cell of row) expect(materialText(example)).toContain(cell)
      }
    }
  })

  it('includes all four state changes prompts and answers', () => {
    const cards = materials.repaso[0]
    expect(cards.rows.map((row) => row[1])).toEqual([
      'Evaporación.', 'Condensación.', 'De líquido a gaseoso.', 'De gaseoso a líquido.',
    ])
    expect(materialText(cards)).toContain('4. Pregunta:')
  })

  it('rejects missing cells and repeated level labels or descriptors', () => {
    const rubric = materials.rubrica[0]
    expect(rubric.rows).toHaveLength(3)
    expect(rubric.columns).toHaveLength(4)
    expect(materialText(rubric)).not.toMatch(/docente|profesor/i)
    expect(materialError('rubrica', { ...rubric, columns: rubric.columns.with(2, ' INICIAL ') })).toContain('nombres diferentes')
    expect(materialError('rubrica', { ...rubric, rows: [['Diseño', 'Describe', 'describe ', 'Explica']] })).toContain('descriptores')
    expect(materialError('rubrica', { ...rubric, rows: [['Diseño', 'Describe']] })).toContain('criterio 1')
  })

  it('uses custom criteria and level names in both exports', () => {
    const rubric = { title: 'Lectura', columns: ['Criterio', 'Básico', 'Avanzado'], rows: [['Inferencia', 'Cita', 'Justifica']] }
    expect(materialError('rubrica', rubric)).toBe('')
    expect(materialText(rubric)).toBe('Lectura\n\n1. Criterio: Inferencia\nBásico: Cita\nAvanzado: Justifica')
    expect(materialCsv(rubric)).toBe('\uFEFF"Título","Criterio","Básico","Avanzado"\r\n"Lectura","Inferencia","Cita","Justifica"')
  })

  it('requires a title and complete, distinct questions', () => {
    const blank = blankMaterial('repaso')
    expect(blank.rows).toEqual([['', '']])
    expect(materialError('repaso', blank)).toContain('título')
    const deck = { ...blank, title: 'Vocabulario' }
    expect(materialError('repaso', deck)).toContain('tarjeta 1')
    expect(materialError('repaso', { ...deck, rows: [['¿Sol?', 'Sun'], [' ¿SOL?', 'Star']] })).toContain('repetidas')
  })

  it('quotes multiline fields and neutralizes formulas only in spreadsheet output', () => {
    const deck = { ...blankMaterial('repaso'), title: 'Suma', rows: [['"Uno", más\nuno', '=1+1']] }
    expect(materialCsv(deck)).toContain('"Suma","""Uno"", más\nuno","\'=1+1"')
    expect(materialText(deck)).toContain('Respuesta: =1+1')
  })
})
