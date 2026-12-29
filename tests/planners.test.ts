import { describe, expect, it } from 'vitest'
import { hasPlanner, initialInputs, planners, type Planner } from '../src/lib/planners'
import { TOOLS } from '../src/tools/catalog'

const calculate = (planner: Planner, edits: Record<string, string> = {}) =>
  planner.calculate({ ...initialInputs(planner), ...edits })

describe('local professional plans', () => {
  it('provides three working presets per planner and rejects empty inputs', () => {
    expect(TOOLS.filter((tool) => tool.kind === 'chat' && hasPlanner(tool.id))).toHaveLength(3)
    for (const list of Object.values(planners)) {
      expect(list).toHaveLength(3)
      for (const planner of list) {
        expect(calculate(planner)).toHaveProperty('rows')
        for (const key of Object.keys(planner.fields)) {
          expect(calculate(planner, { [key]: '' })).toHaveProperty('error')
        }
      }
    }
  })

  it('subtracts both trips and both unloading times including across midnight', () => {
    const route = planners.despachos[0]
    expect(calculate(route)).toMatchObject({
      value: '07:40',
      rows: [['Duración total', '80 min'], ['A · llegada → fin', '08:20 → 08:35'],
        ['B · llegada → fin', '09:05 → 09:20'], ['Saliendo a las 08:00', '20 min tarde']],
    })
    expect(calculate(route, { start: '12:15', limit: '14:30', first: '35', unloadA: '10', second: '45', unloadB: '20' }))
      .toMatchObject({ value: '12:40', rows: expect.arrayContaining([['Saliendo a las 12:15', '25 min de margen']]) })
    expect(calculate(route, { limit: '00:30' })).toMatchObject({ value: '23:10 (-1 d)' })
    expect(calculate(route, { start: '24:01' })).toHaveProperty('error')
    expect(calculate(route, { first: '-1' })).toHaveProperty('error')
  })

  it('keeps the departure, deadline and calculated times distinct in the chat reference', () => {
    const [route, windows, punctuality] = planners.despachos
    expect(calculate(route, { limit: '10:00' })).toMatchObject({
      schedule: [['Salida prevista', '08:00'], ['Límite de entrega', '10:00'],
        ['Última salida posible', '08:40'], ['Fin previsto en B', '09:20']],
    })
    expect(calculate(route, { start: '23:50', limit: '23:59' })).toMatchObject({
      schedule: [['Salida prevista', '23:50'], ['Límite de entrega', '23:59'],
        ['Última salida posible', '22:39'], ['Fin previsto en B', '01:10 (+1 d)']],
    })
    expect(calculate(windows, { closeB: '09:15' })).toMatchObject({
      schedule: expect.arrayContaining([['Ventana B', '08:00–09:15']]),
    })
    expect(calculate(punctuality, { actualA: '08:42' })).toMatchObject({
      schedule: expect.arrayContaining([['A · promesa → llegada', '08:30 → 08:42']]),
    })
  })

  it('checks end of unloading, not just arrival, and counts early deliveries', () => {
    const [, windows, punctuality] = planners.despachos
    expect(calculate(windows)).toMatchObject({ value: 'B → A' })
    expect(calculate(windows, { unload: '61' })).toMatchObject({ value: 'Ninguno' })
    expect(calculate(windows, { openA: '11:00' })).toHaveProperty('error')
    expect(calculate(punctuality)).toMatchObject({ label: '2 de 3 entregas puntuales' })
    expect(calculate(punctuality, { actualB: '09:20' })).toMatchObject({ value: '100 %' })
  })

  it('divides the tank among equal beds and uses measured flow, not area, for time', () => {
    const distribution = planners.riego[0]
    expect(calculate(distribution)).toMatchObject({
      value: '100 L', rows: [['Por superficie', '20 L/m²'], ['Tiempo por turno', '10 min'], ['Total · 3 turnos', '300 L en 30 min']],
    })
    expect(calculate(distribution, { water: '450', beds: '5', area: '7.5', flow: '4.5' }))
      .toMatchObject({ value: '90 L', rows: [['Por superficie', '12 L/m²'], ['Tiempo por turno', '20 min'], ['Total · 5 turnos', '450 L en 100 min']] })
    for (const invalid of ['0', '-1', 'NaN', 'Infinity', '2.5']) {
      expect(calculate(distribution, { beds: invalid })).toHaveProperty('error')
    }
    expect(calculate(distribution, { flow: '0' })).toHaveProperty('error')
  })

  it('excludes the hose change from consumption and keeps rain separate', () => {
    const [, sectors, log] = planners.riego
    expect(calculate(sectors)).toMatchObject({ value: '15 min', rows: expect.arrayContaining([['Consumo', '320 L']]) })
    expect(calculate(sectors, { change: '25' })).toMatchObject({ label: 'Tiempo que falta', value: '5 min' })
    expect(calculate(log)).toMatchObject({ value: '60 L' })
    expect(calculate(log, { flow: '3', rain: '20' })).toMatchObject({ value: '36 L' })
  })

  it('reserves setup and group time before dividing whole seconds, retaining any remainder', () => {
    const [catalog, portraits, bakery] = planners['lista-tomas']
    expect(calculate(catalog)).toMatchObject({ value: '3 min 30 s' })
    expect(calculate(portraits)).toMatchObject({ value: '3 min' })
    expect(calculate(bakery)).toMatchObject({ value: '9 min' })
    expect(calculate(catalog, { total: '25', setup: '4', count: '7', group: '2' }))
      .toMatchObject({ value: '2 min 42 s', rows: expect.arrayContaining([['Margen de ajuste', '6 s'], ['Total con margen', '25 min']]) })
    expect(calculate(catalog, { total: '9' })).toHaveProperty('error')
    expect(calculate(catalog, { count: '0' })).toHaveProperty('error')
  })
})
