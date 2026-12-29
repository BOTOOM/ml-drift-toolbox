const STOPWORDS = new Set(
  ('a al algo alguna algun app aplicacion ayuda ayudame como con cosa cual cuales cuando cuanta cuantas cuanto cuantos cada de del desde donde e el en entre es esta estan estas este esto estos favor hacer hasta hay herramienta la las le lo los me mi mis muy necesito o para podria por programa puedes puedo que quiero quisiera saber se ser sin sobre son su te tengo tener todas todos tu u un una unas unos va van ver y ya')
    .split(' '),
)

const words = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)

const stem = (word: string) => {
  if (word.length > 4 && /[dlnrj]es$/.test(word)) return word.slice(0, -2)
  return word.length > 3 && word.endsWith('s') ? word.slice(0, -1) : word
}

const SYNONYMS = [
  'contar cuenta conteo contador recuento',
  'medir mide medida medicion metrologia',
  'traducir traduce traduccion traductor',
  'transcribir transcribe transcripcion transcriptor',
  'leer lee lector extraer extrae escanear escaner',
  'difuminar difumina desenfocar desenfoque ocultar tapar borrar anonimizar',
  'detectar detecta detector reconocer reconoce identificar identifica identificador clasificar clasifica clasificador',
  'foto fotografia imagen',
  'auto carro coche vehiculo',
  'factura recibo ticket boleta',
  'importe monto precio gasto total valor',
  'sumar suma',
  'basura residuo desecho reciclar reciclaje',
  'placa matricula patente',
  'persona gente',
  'voz audio habla hablan hablando hablante grabacion',
  'cara rostro',
].map((group) => group.split(' ').map(stem))

const INTENTS: Record<string, string> = {
  trafico: 'autos carros motos camiones buses vehículos peatones velocidad calle carretera vía pasan pasando',
  ladrillos: 'bloques tubos sacos materiales unidades costo presupuesto muro obra',
  medidor: 'distancia largo ancho alto longitud área superficie tamaño regla pared piso',
  'profundidad-obra': 'distancia cerca lejos relieve 3d',
  patologias: 'fisuras rajaduras paredes humedad óxido muro',
  aforo: 'contar gente clientes capacidad máxima sala local',
  zona: 'intruso alarma área prohibida peligro personas',
  epp: 'casco chaleco guantes gafas protección obreros',
  piezas: 'contar tornillos tuercas unidades componentes',
  metrologia: 'medir distancia tamaño largo ancho piezas',
  proximidad: 'distancia cerca lejos profundidad',
  residuos: 'basura reciclar reciclaje contenedor caneca desecho separar',
  plantas: 'planta flor hoja árbol especie',
  fauna: 'animal mascota perro gato pájaro',
  'conteo-ingredientes': 'contar unidades empanadas galletas frutas',
  ingredientes: 'comida plato alimento receta',
  etiquetas: 'vencimiento caducidad empaque producto',
  'notas-cocina': 'voz audio grabación dictar pasar texto transcribir',
  ocr: 'texto documento papel contrato carta acta pasar digitalizar',
  placas: 'matrícula patente carro auto vehículo letrero señal',
  anonimizar: 'caras rostros privacidad censurar borrar ocultar foto video',
  audiencias: 'transcribir reunión audio grabación voz texto personas hablando hablantes pasar',
  transcriptor: 'transcribir reunión entrevista audio grabación voz texto personas hablando pasar',
  dictado: 'transcribir voz audio grabación micrófono dictar pasar texto',
  sonidos: 'ruido alarma música oír escuchar',
  traductor: 'traducir idioma texto inglés portugués francés alemán',
  'traductor-legal': 'traducir idioma texto contrato inglés',
  redactor: 'resumir resumen corregir ortografía escribir texto correo',
  chat: 'preguntar conversar asistente escribir correo',
  buscador: 'buscar encontrar objeto perdido llaves',
  fondo: 'fondo difuminar retrato quitar videollamada',
  croma: 'fondo quitar cambiar reemplazar verde',
  objetos: 'cosas objetos reconocer',
  personas: 'contar caras rostros gente grupo',
  ejercicio: 'sentadillas repeticiones entrenamiento gimnasio',
  recibos: 'factura ticket boleta importe monto precio gasto gasté compra supermercado total sumar suma',
  semillero: 'plantas plantines cuántas bandeja',
  germinacion: 'germinó germinaron germinadas semillas porcentaje',
  ganado: 'contar vacas ovejas caballos animales finca potrero',
  floracion: 'flores florecido cultivo dónde',
  riego: 'regar organizar turnos agua finca cultivo parcelas',
  exposicion: 'quemada quemadas sobreexpuesta subexpuesta oscura clara luz sombras foto',
  paleta: 'colores sacar imagen hex combinación',
  tercios: 'componer composición encuadrar mejor foto cuadrícula',
  'espacio-titulo': 'texto título dónde poner portada foto',
  'lista-tomas': 'planear plan sesión fotos fotográfica planos rodaje',
  bultos: 'contar cajas paquetes almacén bodega',
  'peso-volumetrico': 'pesa peso paquete caja envío enviar flete guía dimensiones',
  inventario: 'sumar stock existencias bodega almacén unidades',
  flota: 'camiones buses entraron entran salen salieron acceso contar',
  despachos: 'ordenar entregas camión ruta paradas reparto planificar',
  'tiempo-lectura': 'cuánto tardan demoran leer página texto palabras',
  completar: 'examen ejercicio huecos rellenar espacios alumnos clase',
  cronologia: 'ordenar fechas historia años cronología',
  rubrica: 'calificar evaluar trabajo alumnos estudiantes proyecto nota',
  repaso: 'estudiar apuntes preguntas examen memorizar flashcards',
}

interface Searchable {
  id: string
  title: string
  description: string
  keywords?: string[]
}

export function matchTools<T extends Searchable>(tools: T[], query: string, areaName: (tool: T) => string): T[] {
  const all = words(query)
  if (!all.length) return tools
  const tokens = all.filter((word) => !STOPWORDS.has(word))
  if (!tokens.length) return tools
  const terms = tokens.map(stem).map((token) => SYNONYMS.find((group) => group.includes(token)) ?? [token])
  const scored = tools.map((tool) => {
    const text = words([tool.title, tool.description, areaName(tool), ...(tool.keywords ?? []), INTENTS[tool.id] ?? ''].join(' '))
    return { tool, score: terms.filter((alternatives) => alternatives.some((term) => text.some((word) => word.startsWith(term)))).length }
  })
  const best = Math.max(...scored.map(({ score }) => score))
  if (best * 2 <= terms.length) return []
  return scored.filter(({ score }) => score === best).map(({ tool }) => tool)
}
