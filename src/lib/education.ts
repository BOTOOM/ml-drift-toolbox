export type EducationId = 'rubrica' | 'repaso'

export function hasEducationEditor(id: string): id is EducationId {
  return id === 'rubrica' || id === 'repaso'
}

export interface Material {
  title: string
  columns: string[]
  rows: string[][]
}

const levels = ['Criterio', 'Inicial', 'En desarrollo', 'Logrado']
const sides = ['Pregunta', 'Respuesta']

export const materials: Record<EducationId, Material[]> = {
  rubrica: [
    {
      title: 'Exposición sobre el ciclo del agua',
      columns: levels,
      rows: [
        ['Secuencia de las etapas', 'Nombra una etapa del ciclo.', 'Describe la evaporación y la condensación en orden.', 'Conecta evaporación, condensación y precipitación y explica cómo vuelve a empezar el ciclo.'],
        ['Uso del dibujo', 'Señala un elemento del dibujo.', 'Usa las flechas para mostrar por dónde se mueve el agua.', 'Relaciona cada flecha con la etapa que explica y señala dónde cambia el estado del agua.'],
        ['Claridad oral', 'Lee palabras sueltas del dibujo.', 'Explica cada etapa con una frase propia.', 'Une las ideas con palabras como «primero» y «después» y da un ejemplo cotidiano.'],
      ],
    },
    {
      title: 'Puente de papel',
      columns: levels,
      rows: [
        ['Diseño', 'Muestra el puente sin indicar sus medidas.', 'Indica cómo colocó las dos hojas sobre los apoyos.', 'Justifica los dobleces y comprueba que el puente cubre 20 cm.'],
        ['Prueba de carga', 'Pone monedas sin seguir un orden.', 'Añade las monedas una a una en el centro.', 'Repite el ensayo en las mismas condiciones para comparar la carga.'],
        ['Registro', 'Anota si el puente resistió o cayó.', 'Anota cuántas monedas resistió el puente.', 'Registra cada intento, su carga y dónde empezó a ceder el papel.'],
        ['Propuesta de mejora', 'Reconoce un problema del puente.', 'Propone cambiar un doblez o un apoyo.', 'Vincula un cambio concreto con lo observado y propone cómo probarlo.'],
      ],
    },
    {
      title: 'Ensayo sobre transporte público',
      columns: levels,
      rows: [
        ['Tesis', 'Menciona el tema sin tomar posición.', 'Expone una postura sobre la ampliación del servicio.', 'Delimita a quién afecta la propuesta y sostiene una postura coherente en todo el ensayo.'],
        ['Evidencias', 'Ofrece opiniones sin fuentes.', 'Cita un dato pertinente e identifica la fuente.', 'Explica cómo respalda el dato su tesis y reconoce una limitación de la fuente.'],
        ['Contraargumento', 'Alude a otra postura sin explicarla.', 'Explica una objeción concreta a su tesis.', 'Responde a la objeción con evidencia o ajusta su tesis para tenerla en cuenta.'],
      ],
    },
  ],
  repaso: [
    {
      title: 'Cambios de estado',
      columns: sides,
      rows: [
        ['¿Cómo se llama el paso del agua líquida a vapor desde su superficie?', 'Evaporación.'],
        ['¿Qué proceso transforma el vapor de agua en gotas líquidas?', 'Condensación.'],
        ['¿De qué estado a qué estado pasa el agua al evaporarse?', 'De líquido a gaseoso.'],
        ['¿De qué estado a qué estado pasa el agua al condensarse?', 'De gaseoso a líquido.'],
      ],
    },
    {
      title: 'Historia espacial',
      columns: sides,
      rows: [
        ['¿En qué año se lanzó el Sputnik 1?', 'En 1957.'],
        ['¿Qué hito logró Yuri Gagarin en 1961?', 'Fue el primer ser humano en viajar al espacio.'],
        ['¿En qué año llegó el Apolo 11 a la Luna?', 'En 1969.'],
      ],
    },
    {
      title: 'Área de un rectángulo',
      columns: sides,
      rows: [
        ['¿Cómo se calcula el área de un rectángulo?', 'Se multiplica la base por la altura.'],
        ['Si los dos lados se miden en metros, ¿en qué unidad se expresa el área?', 'En metros cuadrados (m²).'],
        ['¿Qué área tiene un rectángulo de 3 m por 2 m?', '3 m × 2 m = 6 m².'],
      ],
    },
  ],
}

export function blankMaterial(id: EducationId): Material {
  const columns = id === 'rubrica' ? levels : sides
  return { title: '', columns, rows: [columns.map(() => '')] }
}

const normalized = (text: string) => text.trim().normalize('NFC').replace(/\s+/g, ' ').toLowerCase()
const repeated = (cells: string[]) => new Set(cells.map(normalized)).size !== cells.length

export function materialError(id: EducationId, { title, columns, rows }: Material) {
  if (!title.trim()) return 'Escribe un título para el material.'
  if (id === 'rubrica') {
    if (columns.length < 3 || columns.some((label) => !label.trim())) return 'Pon nombre a cada nivel de logro.'
    if (repeated(columns)) return 'Usa nombres diferentes para los niveles y el criterio.'
  }
  const item = id === 'rubrica' ? 'criterio' : 'tarjeta'
  if (!rows.length) return id === 'rubrica' ? 'Añade un criterio.' : 'Añade una tarjeta.'
  for (const [index, row] of rows.entries()) {
    if (row.length !== columns.length || row.some((cell) => !cell.trim())) return `Completa los campos de «${item} ${index + 1}».`
    if (id === 'rubrica' && repeated(row.slice(1))) return `Diferencia los descriptores del criterio ${index + 1}.`
  }
  if (repeated(rows.map(([first]) => first))) return id === 'rubrica' ? 'Hay criterios repetidos.' : 'Hay preguntas repetidas.'
  return ''
}

export function materialText({ title, columns, rows }: Material) {
  const blocks = rows.map((row, i) => row.map((cell, j) =>
    `${j === 0 ? `${i + 1}. ` : ''}${columns[j].trim()}: ${cell.trim()}`
  ).join('\n'))
  return [title.trim(), ...blocks].join('\n\n')
}

function csvCell(value: string) {
  const text = value.trim()
  const safe = /^[=+@-]/.test(text) ? "'" + text : text
  return '"' + safe.replaceAll('"', '""') + '"'
}

export function materialCsv({ title, columns, rows }: Material) {
  const table = [['Título', ...columns], ...rows.map((row) => [title, ...row])]
  return '\uFEFF' + table.map((row) => row.map(csvCell).join(',')).join('\r\n')
}
