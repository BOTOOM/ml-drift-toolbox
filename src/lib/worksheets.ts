import type { TextLine } from '../engines/ocr'

export type Worksheet = 'germination' | 'shipping' | 'inventory' | 'reading' | 'cloze' | 'timeline'

// OCR can return separate boxes for the year and the event, or the SKU and its quantity.
export function joinRows(lines: TextLine[]) {
  const rows: string[] = []
  for (const [index, { box, text }] of lines.entries()) {
    const prev = lines[index - 1]?.box
    if (prev && Math.abs(box.y - prev.y) < Math.min(box.h, prev.h) / 2) {
      rows[rows.length - 1] += ' ' + text.trim()
    } else rows.push(text.trim())
  }
  return rows
}

const number = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2 })
const decimal = (value: string) => Number(value.replace(',', '.'))

export function worksheet(mode: Worksheet, rows: string[]) {
  const source = rows.join('\n')
  const text = source.normalize('NFKC')
  const stats: { label: string; value: string | number }[] = []
  const items: string[] = []
  const review = 'Comprueba el texto reconocido con el original antes de usar el resultado.'
  const invalid = (hint: string) => ({ stats: [], items: [hint, review], text: source })

  switch (mode) {
    case 'germination': {
      const total = [...text.matchAll(/^(?:semillas|total)\s*:\s*(\d{1,8})$/gim)]
      const sprouts = [...text.matchAll(/^brotes\s*:\s*(\d{1,8})$/gim)]
      const seeds = Number(total[0]?.[1])
      const count = Number(sprouts[0]?.[1])
      if (total.length !== 1 || sprouts.length !== 1 || !seeds || count > seeds) {
        return invalid('Usa un solo lote con dos líneas: «Total: 120» y «Brotes: 96». El total debe ser positivo y no menor que los brotes.')
      }
      stats.push({ label: 'germinación', value: number.format(100 * count / seeds) + ' %' }, { label: 'sin brotar', value: seeds - count })
      items.push(`${count} brotes de ${seeds} semillas sembradas.`)
      break
    }
    case 'shipping': {
      const sizes = [...text.matchAll(/^(\d{1,4}(?:[.,]\d{1,2})?)\s*[x×]\s*(\d{1,4}(?:[.,]\d{1,2})?)\s*[x×]\s*(\d{1,4}(?:[.,]\d{1,2})?)\s*cm$/gim)]
      const weights = [...text.matchAll(/^(?:peso\s*:?\s*)?(\d{1,5}(?:[.,]\d{1,3})?)\s*kg$/gim)]
      if (sizes.length !== 1 || weights.length !== 1) return invalid('Busca una sola caja: una línea «60 x 40 x 30 cm» y otra «Peso: 8 kg».')
      const [length, width, height] = sizes[0].slice(1).map(decimal)
      const weight = decimal(weights[0][1])
      const volumetric = length * width * height / 5000
      if (!volumetric || !weight) return invalid('Las tres dimensiones y el peso deben ser positivos.')
      stats.push({ label: 'volumétrico (kg)', value: number.format(volumetric) }, { label: 'mayor peso (kg)', value: number.format(Math.max(weight, volumetric)) })
      items.push(`${length} × ${width} × ${height} cm ÷ 5000 frente a ${number.format(weight)} kg reales.`, 'Confirma el divisor y el redondeo del transportista; no es una cotización.')
      break
    }
    case 'inventory': {
      const units = new Map<string, number>()
      const entries = text.split('\n').filter((row) => /^sku/i.test(row))
      for (const row of entries) {
        const match = /^SKU\s*([A-Z0-9-]+)\s*:\s*(\d{1,8})(?:\s*uds)?$/i.exec(row)
        if (!match) return invalid('Hay una fila SKU incompleta. Usa «SKU 103: 24», una por línea.')
        const id = match[1].toUpperCase()
        units.set(id, (units.get(id) ?? 0) + Number(match[2]))
      }
      if (!units.size) return invalid('No se encontraron filas como «SKU 103: 24».')
      stats.push({ label: 'referencias', value: units.size }, { label: 'unidades', value: [...units.values()].reduce((a, b) => a + b) })
      items.push(`Solo se sumaron las ${entries.length} filas con prefijo SKU.`)
      for (const [sku, quantity] of units) items.push(`SKU ${sku}: ${quantity}`)
      break
    }
    case 'reading': {
      const words = text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0
      if (!words) return invalid('No se reconocieron palabras. Acerca la página a la cámara.')
      for (const rate of [100, 150]) {
        const seconds = Math.ceil(words * 60 / rate)
        stats.push({ label: `a ${rate} palabras/min`, value: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` })
      }
      items.push(`${words} palabras, incluidos los títulos. Duración estimada en minutos y segundos.`)
      break
    }
    case 'cloze': {
      const answers: string[] = []
      const exercise = rows.map((row) => {
        const word = row.match(/\p{L}+/gu)?.filter((w) => w.length >= 5).sort((a, b) => b.length - a.length)[0]
        if (!word) return row
        answers.push(word)
        return row.replace(word, `(${answers.length}) _____`)
      })
      if (!answers.length) return invalid('Usa un texto con palabras de cinco letras o más.')
      stats.push({ label: 'espacios para completar', value: answers.length })
      items.push('Comparte solo el ejercicio con tus estudiantes. La clave se descarga por separado.', review)
      const answerKey = ['Clave:', ...answers.map((word, i) => `${i + 1}. ${word}`)].join('\n')
      return { stats, items, text: exercise.join('\n'), answerKey }
    }
    case 'timeline': {
      const events = rows.filter((row) => /^\d{4}(?!\d)\s*\S/.test(row)).sort((a, b) => Number(a.slice(0, 4)) - Number(b.slice(0, 4)))
      if (events.length < 2) return invalid('Cada fila debe comenzar con un año de cuatro cifras y un hecho. Incluye al menos dos filas.')
      const span = Number(events.at(-1)!.slice(0, 4)) - Number(events[0].slice(0, 4))
      stats.push({ label: 'hechos con año', value: events.length }, { label: 'años entre extremos', value: span })
      return { stats, items: ['Solo se ordenan las filas que empiezan por año.', review], text: events.join('\n') }
    }
  }
  return { stats, items: [...items, review], text: source }
}
