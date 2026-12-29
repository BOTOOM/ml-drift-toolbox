type Input = { label: string; initial: string } & (
  | { type: 'time' }
  | { type: 'number'; min: number; max: number; step: number }
)
type Report = { label: string; value: string; rows: [string, string][]; schedule?: [string, string][] }
type Calculation = Report | { error: string }

export interface Planner {
  title: string
  hint: string
  fields: Record<string, Input>
  calculate: (inputs: Record<string, string>) => Calculation
}

const time = (label: string, initial: string): Input => ({ type: 'time', label, initial })
const number = (label: string, value: number, min = 0, max = 1440, step = 1): Input =>
  ({ type: 'number', label, initial: String(value), min, max, step })
const quantity = (label: string, value: number) => number(label, value, 0.01, 1_000_000, 0.01)
const format = (value: number) => value.toLocaleString('es-CO',
  value > 0 && value < 0.01 ? { maximumSignificantDigits: 3 } : { maximumFractionDigits: 3 })
const pad = (n: number) => String(n).padStart(2, '0')

function clock(minutes: number) {
  const days = Math.floor(minutes / 1440)
  const local = minutes - days * 1440
  return `${pad(Math.floor(local / 60))}:${pad(local % 60)}` + (days ? ` (${days > 0 ? '+' : ''}${days} d)` : '')
}

function plan<K extends string>(title: string, hint: string, fields: Record<K, Input>, compute: (values: Record<K, number>) => Calculation): Planner {
  return {
    title, hint, fields,
    calculate(inputs) {
      const values = {} as Record<K, number>
      for (const key of Object.keys(fields) as K[]) {
        const field = fields[key]
        const raw = inputs[key]?.trim()
        if (!raw) return { error: `Completa «${field.label}».` }
        if (field.type === 'time') {
          if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(raw)) return { error: `Revisa la hora de «${field.label}».` }
          const [hours, minutes] = raw.split(':').map(Number)
          values[key] = hours * 60 + minutes
        } else {
          const n = Number(raw)
          if (!Number.isFinite(n) || n < field.min || n > field.max || Math.abs(n / field.step - Math.round(n / field.step)) > 1e-7) {
            const precision = field.step === 1 ? 'un entero' : 'un número con hasta dos decimales'
            return { error: `«${field.label}» requiere ${precision} entre ${format(field.min)} y ${format(field.max)}.` }
          }
          values[key] = n
        }
      }
      return compute(values)
    },
  }
}

export const initialInputs = (planner: Planner) =>
  Object.fromEntries(Object.entries(planner.fields).map(([id, field]) => [id, field.initial]))

const deadline = plan('Hora límite', 'Dos entregas en orden A → B. El límite incluye la última descarga y corresponde al día de salida.', {
  start: time('Salida prevista', '08:00'),
  limit: time('Límite de entrega', '09:00'),
  first: number('Viaje a A (min)', 20),
  unloadA: number('Descarga A (min)', 15),
  second: number('Viaje A → B (min)', 30),
  unloadB: number('Descarga B (min)', 15),
}, ({ start, limit, first, unloadA, second, unloadB }) => {
  const a = start + first
  const b = a + unloadA + second
  const finish = b + unloadB
  const duration = finish - start
  const latestStart = clock(limit - duration)
  return {
    label: 'Última salida para cumplir', value: latestStart,
    schedule: [
      ['Salida prevista', clock(start)], ['Límite de entrega', clock(limit)],
      ['Última salida posible', latestStart], ['Fin previsto en B', clock(finish)],
    ],
    rows: [
      ['Duración total', `${duration} min`],
      ['A · llegada → fin', `${clock(a)} → ${clock(a + unloadA)}`],
      ['B · llegada → fin', `${clock(b)} → ${clock(finish)}`],
      [`Saliendo a las ${clock(start)}`, finish > limit ? `${finish - limit} min tarde` : `${limit - finish} min de margen`],
    ],
  }
})

const windows = plan('Ventanas de recepción', 'Compara ambos órdenes el mismo día. Cada descarga debe terminar dentro de su ventana.', {
  start: time('Salida', '07:40'),
  travel: number('Cada trayecto (min)', 20),
  unload: number('Cada descarga (min)', 10),
  openA: time('A · apertura', '09:00'), closeA: time('A · cierre', '10:00'),
  openB: time('B · apertura', '08:00'), closeB: time('B · cierre', '09:00'),
}, ({ start, travel, unload, openA, closeA, openB, closeB }) => {
  if (openA >= closeA || openB >= closeB) return { error: 'El cierre debe ser posterior a la apertura de cada parada.' }
  const stops = { A: [openA, closeA], B: [openB, closeB] }
  const rows: Report['rows'] = []
  const valid: string[] = []
  for (const route of [['A', 'B'], ['B', 'A']] as const) {
    let end = start
    let fits = true
    for (const stop of route) {
      const [open, close] = stops[stop]
      const arrival = end + travel
      const wait = Math.max(0, open - arrival)
      end = arrival + wait + unload
      if (end > close) fits = false
      rows.push([`${route.join(' → ')} · ${stop}`, `${clock(arrival)} · espera ${wait} min · fin ${clock(end)}${end > close ? ' (tarde)' : ''}`])
    }
    if (fits) valid.push(route.join(' → '))
  }
  const orders = valid.join(' / ') || 'Ninguno'
  return {
    label: 'Órdenes viables', value: orders, rows,
    schedule: [
      ['Salida prevista', clock(start)], ['Órdenes viables', orders],
      ['Ventana A', `${clock(openA)}–${clock(closeA)}`], ['Ventana B', `${clock(openB)}–${clock(closeB)}`],
    ],
  }
})

const punctuality = plan('Puntualidad', 'Compara tres entregas del mismo día. Llegar antes o a la hora cuenta como puntual.', {
  dueA: time('A · promesa', '08:30'), actualA: time('A · llegada', '08:25'),
  dueB: time('B · promesa', '09:20'), actualB: time('B · llegada', '09:32'),
  dueC: time('C · promesa', '10:00'), actualC: time('C · llegada', '10:00'),
}, ({ dueA, actualA, dueB, actualB, dueC, actualC }) => {
  const delays = [actualA - dueA, actualB - dueB, actualC - dueC]
  const onTime = delays.filter((delay) => delay <= 0).length
  return {
    label: `${onTime} de 3 entregas puntuales`, value: `${format(onTime * 100 / 3)} %`,
    schedule: [
      ['A · promesa → llegada', `${clock(dueA)} → ${clock(actualA)}`],
      ['B · promesa → llegada', `${clock(dueB)} → ${clock(actualB)}`],
      ['C · promesa → llegada', `${clock(dueC)} → ${clock(actualC)}`],
    ],
    rows: delays.map((delay, i) => [`Entrega ${'ABC'[i]}`, delay === 0 ? 'A tiempo' : `${Math.abs(delay)} min ${delay > 0 ? 'tarde' : 'antes'}`]),
  }
})

const distribute = plan('Repartir agua', 'Bancales iguales, regados uno a la vez. Los totales usan valores sin redondear.', {
  water: quantity('Agua disponible (L)', 300),
  beds: number('Bancales', 3, 1, 10000),
  area: quantity('Área por bancal (m²)', 5),
  flow: quantity('Caudal (L/min)', 10),
}, ({ water, beds, area, flow }) => {
  const share = water / beds
  return {
    label: 'Agua por bancal', value: `${format(share)} L`,
    rows: [
      ['Por superficie', `${format(share / area)} L/m²`],
      ['Tiempo por turno', `${format(share / flow)} min`],
      [`Total · ${beds} turnos`, `${format(water)} L en ${format(water / flow)} min`],
    ],
  }
})

const sectors = plan('Dos sectores', 'Riego consecutivo. Durante el cambio de manguera no se consume agua.', {
  start: time('Inicio', '06:00'), end: time('Cierre', '07:00'),
  north: number('Norte (min)', 15, 1), south: number('Sur (min)', 25, 1),
  change: number('Cambio (min)', 5), flow: quantity('Caudal (L/min)', 8),
}, ({ start, end, north, south, change, flow }) => {
  if (end <= start) return { error: 'El cierre debe ser posterior al inicio del mismo día.' }
  const next = start + north + change
  const spare = end - next - south
  return {
    label: spare >= 0 ? 'Tiempo libre' : 'Tiempo que falta', value: `${Math.abs(spare)} min`,
    rows: [
      ['Norte', `${clock(start)} → ${clock(start + north)} · ${format(north * flow)} L`],
      ['Sur', `${clock(next)} → ${clock(next + south)} · ${format(south * flow)} L`],
      ['Consumo', `${format((north + south) * flow)} L`],
    ],
  }
})

const irrigationLog = plan('Registro de parcela', 'Una medición por parcela. La lluvia es volumen bruto, no agua aprovechable estimada.', {
  area: quantity('Área (m²)', 20), rain: number('Lluvia (mm)', 2, 0, 10000, 0.01),
  duration: number('Duración (min)', 12), flow: quantity('Caudal (L/min)', 5),
}, ({ area, rain, duration, flow }) => ({
  label: 'Agua de riego', value: `${format(duration * flow)} L`,
  rows: [['Riego por superficie', `${format(duration * flow / area)} L/m²`], ['Lluvia sobre la parcela', `${format(rain * area)} L`]],
}))

function durationText(seconds: number) {
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  if (!minutes) return `${rest} s`
  return rest ? `${minutes} min ${rest} s` : `${minutes} min`
}

function photos(title: string, hint: string, minutes: number, setup: number, count: number, group: number) {
  return plan(title, hint, {
    total: number('Sesión (min)', minutes, 1),
    setup: number('Preparación (min)', setup),
    count: number('Tomas individuales', count, 1, 1000),
    group: number('Foto de conjunto (min)', group),
  }, ({ total, setup, count, group }) => {
    const available = (total - setup - group) * 60
    if (available < count) return { error: 'Reserva al menos un segundo por toma después de la preparación y la foto de conjunto.' }
    const seconds = Math.floor(available / count)
    const remainder = available - seconds * count
    return {
      label: 'Tiempo por toma individual', value: durationText(seconds),
      rows: [
        ['Preparación', `${setup} min`],
        [`${count} tomas individuales`, durationText(seconds * count)],
        ['Foto de conjunto', group ? `${group} min` : 'Sin foto de conjunto'],
        ['Margen de ajuste', `${remainder} s`],
        ['Total con margen', `${total} min`],
      ],
    }
  })
}

export const planners = {
  despachos: [deadline, windows, punctuality],
  riego: [distribute, sectors, irrigationLog],
  'lista-tomas': [
    photos('Catálogo de cerámica', 'Una frontal por taza con luz de ventana y una foto final de conjunto.', 30, 5, 6, 4),
    photos('Retratos al atardecer', 'Retratos verticales con espacio para un título. Ajusta la preparación antes de la puesta del sol.', 20, 5, 5, 0),
    photos('Reportaje de panadería', 'Fotos horizontales del proceso, sin mostrar caras. Reserva tiempo para preparar la luz.', 40, 4, 4, 0),
  ],
}
export type PlannerId = keyof typeof planners
export const hasPlanner = (id: string): id is PlannerId => Object.hasOwn(planners, id)
