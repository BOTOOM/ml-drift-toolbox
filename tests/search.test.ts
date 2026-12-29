import { describe, expect, it } from 'vitest'
import { searchTools } from '../src/tools/catalog'

const ids = (query: string) => searchTools(query).map((tool) => tool.id)

describe('intent search', () => {
  it.each([
    ['quiero sumar los importes de una factura', 'recibos'],
    ['necesito saber cuánto gasté en el supermercado', 'recibos'],
    ['contar los carros que pasan por mi calle', 'trafico'],
    ['¿cómo puedo medir el ancho de una pared?', 'medidor'],
    ['traducir un texto al inglés', 'traductor'],
    ['pasar la grabación de una reunión a texto', 'transcriptor'],
    ['cuántas personas están hablando', 'transcriptor'],
    ['leer la matrícula de un coche', 'placas'],
    ['borrar las caras de una foto', 'anonimizar'],
    ['en qué contenedor va esta basura', 'residuos'],
    ['quitar el fondo', 'croma'],
    ['contar tornillos', 'piezas'],
    ['cuánto pesa mi paquete para el envío', 'peso-volumetrico'],
    ['organizar el riego de la finca', 'riego'],
    ['calificar un trabajo de mis alumnos', 'rubrica'],
    ['ordenar las entregas del camión', 'despachos'],
    ['cuántas plantas hay en la bandeja', 'semillero'],
    ['hacer un examen con huecos', 'completar'],
    ['cuánto tardan en leer esta página', 'tiempo-lectura'],
    ['planear una sesión de fotos', 'lista-tomas'],
    ['dónde hay flores en mi cultivo', 'floracion'],
    ['cuántos camiones entraron', 'flota'],
    ['componer mejor mi foto', 'tercios'],
    ['saber si la foto está quemada', 'exposicion'],
    ['contar vacas', 'ganado'],
  ])('%s', (query, id) => {
    expect(ids(query)).toContain(id)
  })

  it('keeps only the closest matches', () => {
    expect(ids('quiero sumar los importes de una factura')).toEqual(['recibos'])
  })

  it('matches while a word is still being typed', () => {
    expect(ids('matric')).toContain('placas')
  })

  it('returns nothing for unrelated requests', () => {
    expect(ids('quiero pilotar un submarino')).toEqual([])
  })
})
