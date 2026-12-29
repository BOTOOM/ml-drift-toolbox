import type { ModelId } from '../engines/models'
import { CLASS } from '../lib/labels'
import type { PhotoSampleId } from '../ui/samples'

export type Sample = 'gente' | 'obra' | 'ladrillos' | 'perro' | 'persona' | 'planta' | 'grieta' | 'comida' | 'trafico' | 'documento' | 'conversacion'
export type VisionSample = Sample | readonly [PhotoSampleId, ...PhotoSampleId[]]

export interface PromptPreset {
  label: string
  /** CLIPSeg only understands English prompts. */
  en: string
}

export type VisionTask =
  | { type: 'detect'; classes?: number[]; line?: boolean; zone?: 'inside' | 'capacity' }
  | { type: 'prompt'; prompts: PromptPreset[]; ppe?: boolean }
  | { type: 'exemplar'; unit: string }
  | { type: 'measure' }
  | { type: 'depth' }
  | { type: 'classify'; guide?: 'residuos' | 'cocina' }
  | { type: 'plant' }
  | { type: 'people-mask'; effect: 'blur' | 'replace' | 'stats' }
  | { type: 'street' }
  | { type: 'pose'; mode: 'ergonomia' | 'caida' | 'repeticiones' }
  | { type: 'face'; effect: 'blur' | 'count' }
  | { type: 'ocr'; post: 'text' | 'total' | 'plate' }

export type ToolKind =
  | { kind: 'vision'; task: VisionTask; sample: VisionSample }
  | { kind: 'audio'; task: 'transcribe' | 'sounds'; diarize?: boolean; sample?: Sample }
  | { kind: 'chat'; system: string; starters: string[]; translator?: boolean }

export type Tool = ToolKind & {
  id: string
  area: AreaId
  title: string
  description: string
  keywords?: string[]
}

export type AreaId = 'civil' | 'sst' | 'meca' | 'ambiente' | 'cocina' | 'legal' | 'lenguaje' | 'diaria'

export const AREAS: { id: AreaId; name: string; emoji: string }[] = [
  { id: 'civil', name: 'Ingeniería Civil', emoji: '🏗️' },
  { id: 'sst', name: 'Seguridad en el Trabajo', emoji: '🦺' },
  { id: 'meca', name: 'Ingeniería Mecatrónica', emoji: '🤖' },
  { id: 'ambiente', name: 'Ingeniería Ambiental', emoji: '🌿' },
  { id: 'cocina', name: 'Cocina y Gastronomía', emoji: '🍳' },
  { id: 'legal', name: 'Legal y Documentos', emoji: '⚖️' },
  { id: 'lenguaje', name: 'Audio y Lenguaje', emoji: '🎙️' },
  { id: 'diaria', name: 'Vida Diaria', emoji: '🏠' },
]

const p = (label: string, en: string): PromptPreset => ({ label, en })
const { person, bicycle, car, motorcycle, bus, truck } = CLASS
const VEHICLES = [car, motorcycle, bus, truck, bicycle]

const vision = (area: AreaId, id: string, title: string, description: string, sample: VisionSample, task: VisionTask, keywords?: string[]): Tool =>
  ({ area, id, title, description, kind: 'vision', sample, task, keywords })

const chat = (area: AreaId, id: string, title: string, description: string, role: string, starters: string[], translator = false, keywords?: string[]): Tool => ({
  area,
  id,
  title,
  description,
  kind: 'chat',
  translator,
  starters,
  keywords,
  system: translator ? role : `${role} Responde en español, de forma clara y concreta. Si no estás seguro de un dato o norma, dilo.`,
})

export const TOOLS: Tool[] = [
  vision('civil', 'trafico', 'Conteo de tráfico y velocidad', 'Cuenta autos, motos, buses, camiones y peatones que cruzan una línea y estima su velocidad.', 'trafico', { type: 'detect', classes: [...VEHICLES, person], line: true }),
  vision('civil', 'ladrillos', 'Contador de ladrillos y materiales', 'Marca un ladrillo (o bloque, tubo, saco) y cuenta todos los iguales, con cálculo de costo.', ['bloques', 'muro'], { type: 'exemplar', unit: 'ladrillos' }),
  vision('civil', 'medidor', 'Medidor de distancias y áreas', 'Calibra con un objeto de tamaño conocido y mide longitudes y áreas sobre la foto.', ['regla', 'baldosas', 'muro'], { type: 'measure' }),
  vision('civil', 'profundidad-obra', 'Mapa de profundidad de obra', 'Visualiza qué está más cerca y compara profundidades relativas entre puntos.', 'obra', { type: 'depth' }),
  vision('civil', 'patologias', 'Localizador de grietas y daños', 'Orienta la búsqueda de grietas, humedad u óxido describiendo lo que buscas (experimental).', 'grieta', { type: 'prompt', prompts: [p('Grietas', 'a fissure'), p('Humedad', 'water stain'), p('Óxido', 'rust'), p('Ladrillo', 'a brick'), p('Mortero', 'mortar joints')] }),
  vision('civil', 'calle', 'Análisis de vía y espacio público', 'Porcentaje de calzada, acera, edificios, vegetación y cielo en la escena.', 'gente', { type: 'street' }),

  vision('sst', 'zona', 'Monitor de zona restringida', 'Dibuja una zona y recibe alerta cuando entra una persona.', ['zona-obra', 'zona-calle'], { type: 'detect', classes: [person], zone: 'inside' }),
  vision('sst', 'aforo', 'Control de aforo', 'Cuenta personas en pantalla y alerta al superar la capacidad máxima.', ['calle', 'obra'], { type: 'detect', classes: [person], zone: 'capacity' }),
  vision('sst', 'epp', 'Detector de equipos de protección', 'Resalta posibles coincidencias visuales de cascos, chalecos, guantes o gafas; no verifica el cumplimiento de seguridad.', 'obra', { type: 'prompt', ppe: true, prompts: [p('Casco', 'a hard hat'), p('Chaleco reflectivo', 'a high visibility safety vest'), p('Guantes', 'gloves'), p('Gafas', 'safety glasses'), p('Extintor', 'a fire extinguisher')] }, ['EPP']),
  vision('sst', 'ergonomia', 'Evaluación ergonómica', 'Ángulos de tronco, cuello y rodillas para detectar posturas de riesgo.', 'obra', { type: 'pose', mode: 'ergonomia' }),
  vision('sst', 'caidas', 'Detector de caídas', 'Alerta cuando el cuerpo pasa a una posición horizontal.', 'gente', { type: 'pose', mode: 'caida' }),
  chat('sst', 'checklist', 'Asistente de seguridad y salud en el trabajo', 'Genera listas de inspección, análisis de riesgos y charlas de 5 minutos.', 'Eres un especialista en seguridad y salud en el trabajo.', ['Prepara una lista de verificación para trabajo en alturas', 'Análisis de riesgo para soldadura', 'Charla de 5 minutos sobre equipos de protección personal'], false, ['SST', 'checklist']),

  vision('meca', 'inspeccion', 'Inspección visual en vivo', 'Detección de 80 clases de objetos con la cámara, con latencia y FPS.', ['calle', 'obra', 'perro'], { type: 'detect' }),
  vision('meca', 'piezas', 'Conteo de piezas', 'Marca una pieza (tornillo, tuerca, componente) y cuenta las iguales.', ['arandelas', 'muro'], { type: 'exemplar', unit: 'piezas' }),
  vision('meca', 'proximidad', 'Sensor de proximidad por visión', 'Mapa de cercanía tipo sensor de profundidad usando una sola cámara.', 'gente', { type: 'depth' }),
  vision('meca', 'pose-robot', 'Seguimiento de articulaciones', '17 puntos del cuerpo y sus ángulos, útil para teleoperación y robótica.', 'gente', { type: 'pose', mode: 'repeticiones' }),
  vision('meca', 'metrologia', 'Metrología sobre imagen', 'Mide piezas con una referencia de escala en el mismo plano.', ['regla', 'baldosas', 'muro'], { type: 'measure' }),
  chat('meca', 'asistente-meca', 'Asistente mecatrónico', 'Electrónica, control, PLC, Arduino y mecanismos.', 'Eres un ingeniero mecatrónico experto en electrónica, control y automatización.', ['Código Arduino para controlar un servo con un potenciómetro', 'Explica un control PID y cómo sintonizarlo', '¿Cómo calculo la resistencia para un LED a 12 V?']),

  vision('ambiente', 'residuos', 'Clasificador de residuos', 'Sugiere en qué contenedor va cada objeto.', 'comida', { type: 'classify', guide: 'residuos' }),
  vision('ambiente', 'plantas', 'Identificador de plantas', 'Reconoce 1081 especies de plantas por foto. Si la especie no está en la lista (como el girasol), elige otra.', 'planta', { type: 'plant' }),
  vision('ambiente', 'fauna', 'Identificador de fauna y entorno', 'Clasifica animales y escenas entre 1000 categorías.', 'perro', { type: 'classify' }),
  vision('ambiente', 'cobertura', 'Cobertura vegetal y uso de suelo', 'Estima qué porcentaje de la vista urbana es vegetación, vía o construcción.', 'gente', { type: 'street' }),
  vision('ambiente', 'contaminacion', 'Localizador de basura y vertidos', 'Resalta basura, plásticos, humo o agua en la imagen.', 'gente', { type: 'prompt', prompts: [p('Basura', 'trash'), p('Plástico', 'plastic waste'), p('Humo', 'smoke'), p('Agua', 'water'), p('Árboles', 'trees')] }),
  chat('ambiente', 'impacto', 'Asistente de impacto ambiental', 'Matrices de impacto, planes de manejo y normativa.', 'Eres un ingeniero ambiental.', ['Matriz de impacto para una obra vial', 'Plan de manejo de residuos de construcción', 'Cómo medir la huella de carbono de una oficina']),

  vision('cocina', 'ingredientes', 'Identificador de platos e ingredientes', 'Reconoce alimentos a partir de una foto.', 'comida', { type: 'classify', guide: 'cocina' }),
  vision('cocina', 'conteo-ingredientes', 'Contador de porciones', 'Marca una empanada, galleta o fruta y cuenta cuántas hay.', ['galletas', 'comida'], { type: 'exemplar', unit: 'porciones' }),
  vision('cocina', 'emplatado', 'Localizador de ingredientes', 'Pregunta dónde está cada ingrediente en la mesa.', 'comida', { type: 'prompt', prompts: [p('Arroz', 'rice'), p('Verduras', 'vegetables'), p('Carne', 'meat'), p('Salsa', 'sauce'), p('Plato', 'a plate')] }),
  chat('cocina', 'chef', 'Chef local y sustituciones', 'Recetas, reemplazos de ingredientes y escalado de porciones.', 'Eres un chef profesional.', ['Receta con arroz, huevo y tomate', '¿Con qué sustituyo la mantequilla en una torta?', 'Escala una receta de 4 a 25 porciones']),
  { area: 'cocina', id: 'notas-cocina', title: 'Notas de cocina por voz', description: 'Dicta recetas o pedidos con las manos ocupadas.', kind: 'audio', task: 'transcribe', sample: 'conversacion' },
  vision('cocina', 'etiquetas', 'Lector de etiquetas', 'Extrae ingredientes y fechas de vencimiento de un empaque.', 'documento', { type: 'ocr', post: 'text' }),

  vision('legal', 'ocr', 'Escáner de documentos (OCR)', 'Extrae el texto de contratos, actas o cartas sin subirlos a internet.', 'documento', { type: 'ocr', post: 'text' }),
  chat('legal', 'contratos', 'Revisor privado de contratos', 'Pega o adjunta un contrato y detecta riesgos. Todo queda en tu equipo.', 'Eres un asistente legal que revisa contratos, señala cláusulas riesgosas, obligaciones y plazos. Aclara que no sustituyes a un abogado.', ['Resume las obligaciones de cada parte', '¿Qué cláusulas son riesgosas para mí?', 'Redacta una cláusula de confidencialidad']),
  { area: 'legal', id: 'audiencias', title: 'Actas de audiencias y reuniones', description: 'Transcribe distinguiendo quién habla y cuántas personas participan.', kind: 'audio', task: 'transcribe', diarize: true, sample: 'conversacion' },
  vision('legal', 'anonimizar', 'Anonimizador de rostros', 'Difumina rostros antes de compartir fotos o videos como evidencia.', 'gente', { type: 'face', effect: 'blur' }),
  vision('legal', 'placas', 'Lector de placas y rótulos', 'Lee placas, señales y rótulos presentes en una foto o video.', 'documento', { type: 'ocr', post: 'plate' }),
  chat('legal', 'traductor-legal', 'Traductor legal y técnico', 'Traducción formal de textos jurídicos.', 'Eres un traductor jurídico. Traduce con registro formal y conserva la numeración. Responde solo con la traducción.', ['El arrendatario deberá pagar el canon dentro de los primeros cinco días de cada mes.'], true),

  chat('lenguaje', 'chat', 'Chat local privado', 'Conversa con un modelo que corre en tu navegador.', 'Eres un asistente útil.', ['Explícame qué es la inteligencia artificial local', 'Ayúdame a escribir un correo formal', 'Dame ideas de proyectos con visión por computador']),
  chat('lenguaje', 'traductor', 'Traductor multilingüe', 'Traduce entre español, inglés, portugués, francés y más.', 'Eres un traductor profesional. Responde solo con la traducción.', ['¿Dónde queda la estación de tren más cercana?'], true),
  { area: 'lenguaje', id: 'transcriptor', title: 'Transcriptor con hablantes', description: 'Audio o micrófono a texto con separación por persona.', kind: 'audio', task: 'transcribe', diarize: true, sample: 'conversacion' },
  { area: 'lenguaje', id: 'dictado', title: 'Dictado rápido', description: 'Convierte una nota de voz en texto.', kind: 'audio', task: 'transcribe', sample: 'conversacion' },
  { area: 'lenguaje', id: 'sonidos', title: 'Detector de sonidos', description: 'Identifica alarmas, voces, música, motores y 500 sonidos más.', kind: 'audio', task: 'sounds', sample: 'conversacion' },
  chat('lenguaje', 'redactor', 'Resumen y redacción', 'Resume, corrige y reescribe textos.', 'Eres un editor de textos. Resumes y corriges conservando el sentido.', ['Corrige la ortografía de: "haber si nos vemos mas tarde"', 'Resume este texto en 3 puntos:']),

  vision('diaria', 'objetos', 'Detector de objetos', 'Toma una foto o usa la cámara para saber qué hay.', ['calle', 'obra', 'perro'], { type: 'detect' }),
  vision('diaria', 'buscador', 'Encuentra lo que describas', 'Escribe "llaves" o "taza roja" (en inglés) y lo resalta.', 'perro', { type: 'prompt', prompts: [p('Perro', 'a dog'), p('Persona', 'a person'), p('Llaves', 'keys'), p('Celular', 'a mobile phone'), p('Zapatos', 'shoes')] }),
  vision('diaria', 'fondo', 'Desenfoque de fondo', 'Retrato con fondo difuminado, como en videollamadas.', 'persona', { type: 'people-mask', effect: 'blur' }),
  vision('diaria', 'croma', 'Fondo virtual', 'Reemplaza el fondo por un color sin pantalla verde.', 'persona', { type: 'people-mask', effect: 'replace' }),
  vision('diaria', 'recibos', 'Lector de recibos', 'Lee un recibo y suma los valores encontrados.', 'documento', { type: 'ocr', post: 'total' }),
  vision('diaria', 'ejercicio', 'Contador de repeticiones', 'Cuenta sentadillas con la cámara o un video.', 'gente', { type: 'pose', mode: 'repeticiones' }),
  vision('diaria', 'personas', 'Contador de rostros', 'Cuántas caras hay en la foto del grupo.', 'gente', { type: 'face', effect: 'count' }),
]

export const toolModels = (tool: Tool): ModelId[] => {
  if (tool.kind === 'chat') return []
  if (tool.kind === 'audio') {
    if (tool.task === 'sounds') return ['yamnet']
    return tool.diarize ? ['vad', 'whisperTiny', 'speaker'] : ['vad', 'whisperTiny']
  }
  const models: Record<VisionTask['type'], ModelId[]> = {
    detect: ['yolox'], prompt: ['clipseg'], exemplar: [], measure: [], depth: ['depth'], classify: ['classifier'],
    plant: ['plant'], 'people-mask': ['selfie'], street: ['street'], pose: ['yolox', 'pose'], face: ['face'], ocr: ['ocr'],
  }
  return models[tool.task.type]
}

const normalizeText = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export function searchTools(query: string) {
  const tokens = normalizeText(query).trim().split(/\s+/u).filter(Boolean)
  if (!tokens.length) return TOOLS
  return TOOLS.filter((tool) => {
    const area = AREAS.find((item) => item.id === tool.area)!.name
    const text = normalizeText([tool.title, tool.description, area, ...(tool.keywords ?? [])].join(' '))
    return tokens.every((token) => text.includes(token))
  })
}
