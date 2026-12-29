import type { ModelId } from '../engines/models'
import type { Worksheet } from '../lib/worksheets'
import { professionalExamples } from './professionalExamples'
import { CLASS } from '../lib/labels'
import type { PhotoSampleId } from '../ui/samples'
import { matchTools } from './search'

export type Sample =
  | 'gente'
  | 'obra'
  | 'ladrillos'
  | 'perro'
  | 'persona'
  | 'planta'
  | 'grieta'
  | 'comida'
  | 'trafico'
  | 'documento'
  | 'conversacion'
  | 'portada'
  | 'ganado'
  | 'semillero'
  | 'siembra'
  | 'bultos'
  | 'guia'
  | 'inventario'
  | 'lectura'
  | 'historia'
  | 'cocinaPedido'
  | 'dictadoNota'
  | 'audienciaReunion'
  | 'sonidosEntorno'
export type VisionSample = Sample | readonly [PhotoSampleId, ...PhotoSampleId[]]

export interface AudioExample {
  sample: Sample
  label: string
  description: string
  language?: 'auto' | 'es' | 'en'
}

export interface ChatExample {
  label: string
  description: string
  prompt: string
  target?: string
}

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
  | { type: 'face'; effect: 'blur' | 'count' | 'thirds' }
  | { type: 'pixels'; mode: 'exposure' | 'palette' | 'seedlings' }
  | { type: 'ocr'; post: 'text' | 'total' | 'plate' | Worksheet }

export type ToolKind =
  | { kind: 'vision'; task: VisionTask; sample: VisionSample }
  | { kind: 'audio'; task: 'transcribe' | 'sounds'; diarize?: boolean; sample?: Sample; examples?: AudioExample[] }
  | { kind: 'chat'; system: string; starters: ChatExample[]; translator?: boolean }

export type Tool = ToolKind & {
  id: string
  area: AreaId
  title: string
  description: string
  keywords?: string[]
}

export type AreaId = 'civil' | 'sst' | 'meca' | 'ambiente' | 'cocina' | 'legal' | 'lenguaje' | 'diaria'
  | 'agro' | 'foto' | 'logistica' | 'educacion'

export const AREAS: { id: AreaId; name: string; emoji: string }[] = [
  { id: 'civil', name: 'Ingeniería Civil', emoji: '🏗️' },
  { id: 'sst', name: 'Seguridad en el Trabajo', emoji: '🦺' },
  { id: 'meca', name: 'Ingeniería Mecatrónica', emoji: '🤖' },
  { id: 'ambiente', name: 'Ingeniería Ambiental', emoji: '🌿' },
  { id: 'cocina', name: 'Cocina y Gastronomía', emoji: '🍳' },
  { id: 'legal', name: 'Legal y Documentos', emoji: '⚖️' },
  { id: 'lenguaje', name: 'Audio y Lenguaje', emoji: '🎙️' },
  { id: 'diaria', name: 'Vida Diaria', emoji: '🏠' },
  { id: 'agro', name: 'Agricultura y Ganadería', emoji: '🌱' },
  { id: 'foto', name: 'Fotografía', emoji: '📷' },
  { id: 'logistica', name: 'Logística', emoji: '📦' },
  { id: 'educacion', name: 'Educación', emoji: '📚' },
]

const p = (label: string, en: string): PromptPreset => ({ label, en })
const { person, bicycle, car, motorcycle, bus, truck } = CLASS
const VEHICLES = [car, motorcycle, bus, truck, bicycle]

const vision = (area: AreaId, id: string, title: string, description: string, sample: VisionSample, task: VisionTask, keywords?: string[]): Tool =>
  ({ area, id, title, description, kind: 'vision', sample, task, keywords })

const chat = (area: AreaId, id: string, title: string, description: string, role: string, starters: ChatExample[], translator = false, keywords?: string[]): Tool => ({
  area,
  id,
  title,
  description,
  kind: 'chat',
  translator,
  starters,
  keywords,
  system: translator
    ? role
    : `${role} Responde siempre en español, de forma clara y concreta. Cumple exactamente el formato, la cantidad de puntos, las columnas y todas las restricciones que pida el usuario antes de terminar; no omitas requisitos. Si no estás seguro de un dato o norma, dilo.`,
})

const audio = (
  area: AreaId,
  id: string,
  title: string,
  description: string,
  task: 'transcribe' | 'sounds',
  examples: AudioExample[],
  diarize = false,
): Tool => ({
  area,
  id,
  title,
  description,
  kind: 'audio',
  task,
  diarize,
  sample: examples[0]?.sample,
  examples,
})

export const TOOLS: Tool[] = [
  vision('civil', 'trafico', 'Conteo de tráfico y velocidad', 'Cuenta cruces de vehículos y detecciones de personas por separado. Estima la velocidad vehicular con una escala configurada.', 'trafico', { type: 'detect', classes: [...VEHICLES, person], line: true }),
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
  chat('sst', 'checklist', 'Asistente de seguridad y salud en el trabajo', 'Genera listas de inspección, análisis de riesgos y charlas de 5 minutos.', 'Eres un especialista en seguridad y salud en el trabajo.', [
    { label: 'Lista para trabajo en alturas', description: 'Inspección previa de un andamio a 6 m.', prompt: 'Prepara una lista de verificación previa para un andamio tubular de 6 m de altura donde dos trabajadores pintarán una fachada.\nRequisitos obligatorios:\n- Exactamente 10 puntos numerados del 1 al 10.\n- Cubre arnés, línea de vida, anclajes, barandas y clima.\n- Termina cada punto con: [ ] Cumple / [ ] No cumple.' },
    { label: 'Análisis de riesgo de soldadura', description: 'Tabla de peligros y controles.', prompt: 'Haz un análisis de riesgos para soldar con arco eléctrico una estructura metálica dentro de una bodega con poca ventilación.\nRequisitos obligatorios:\n- Responde con una tabla Markdown con exactamente estas 4 columnas: | Actividad | Peligro | Consecuencia | Control |\n- Incluye exactamente 5 filas.' },
    { label: 'Charla de 5 minutos', description: 'Guion listo para leer al equipo.', prompt: 'Escribe el guion de una charla de seguridad de 5 minutos para una cuadrilla de obra sobre el uso correcto de guantes y gafas.\nRequisitos obligatorios:\n1. Introducción breve.\n2. Un ejemplo de accidente típico.\n3. Tres reglas prácticas.\n4. Exactamente 3 preguntas finales numeradas.' },
  ], false, ['SST', 'checklist']),

  vision('meca', 'inspeccion', 'Inspección visual en vivo', 'Detección de 80 clases de objetos con la cámara, con latencia y FPS.', ['calle', 'obra', 'perro'], { type: 'detect' }),
  vision('meca', 'piezas', 'Conteo de piezas', 'Marca una pieza (tornillo, tuerca, componente) y cuenta las iguales.', ['arandelas', 'muro'], { type: 'exemplar', unit: 'piezas' }),
  vision('meca', 'proximidad', 'Sensor de proximidad por visión', 'Mapa de cercanía tipo sensor de profundidad usando una sola cámara.', 'gente', { type: 'depth' }),
  vision('meca', 'pose-robot', 'Seguimiento de articulaciones', '17 puntos del cuerpo y sus ángulos, útil para teleoperación y robótica.', 'gente', { type: 'pose', mode: 'repeticiones' }),
  vision('meca', 'metrologia', 'Metrología sobre imagen', 'Mide piezas con una referencia de escala en el mismo plano.', ['regla', 'baldosas', 'muro'], { type: 'measure' }),
  chat('meca', 'asistente-meca', 'Asistente mecatrónico', 'Electrónica, control, PLC, Arduino y mecanismos.', 'Eres un ingeniero mecatrónico experto en electrónica, control y automatización.', [
    { label: 'Servo con potenciómetro', description: 'Código Arduino comentado.', prompt: 'Escribe un sketch completo de Arduino Uno para controlar un servo SG90 con un potenciómetro de 10 kΩ.\nRequisitos obligatorios:\n- Servo en pin 9 y potenciómetro en A0.\n- Usa promedio de 5 lecturas para suavizar la señal.\n- Incluye comentarios breves en español.' },
    { label: 'Resistencia para un LED', description: 'Cálculo paso a paso.', prompt: 'Calcula la resistencia para un LED rojo (2 V, 20 mA) alimentado con 12 V.\nResponde en 4 pasos numerados:\n1. Fórmula.\n2. Cálculo numérico en ohmios.\n3. Valor comercial más cercano.\n4. Potencia mínima en vatios.' },
    { label: 'Sintonizar un PID', description: 'Método práctico para un motor.', prompt: 'Explica cómo sintonizar a mano un control PID de velocidad para un motor DC.\nIncluye exactamente estas 3 secciones:\n1. Qué hace Kp, Ki y Kd.\n2. En qué orden ajustarlos.\n3. Síntomas de que cada ganancia está demasiado alta.' },
  ]),

  vision('ambiente', 'residuos', 'Clasificador de residuos', 'Sugiere en qué contenedor va cada objeto.', 'comida', { type: 'classify', guide: 'residuos' }),
  vision('ambiente', 'plantas', 'Identificador de plantas', 'Reconoce 1081 especies de plantas por foto. Si la especie no está en la lista (como el girasol), elige otra.', 'planta', { type: 'plant' }),
  vision('ambiente', 'fauna', 'Identificador de fauna y entorno', 'Clasifica animales y escenas entre 1000 categorías.', 'perro', { type: 'classify' }),
  vision('ambiente', 'cobertura', 'Cobertura vegetal y uso de suelo', 'Estima qué porcentaje de la vista urbana es vegetación, vía o construcción.', 'gente', { type: 'street' }),
  vision('ambiente', 'contaminacion', 'Localizador de basura y vertidos', 'Resalta basura, plásticos, humo o agua en la imagen.', 'gente', { type: 'prompt', prompts: [p('Basura', 'trash'), p('Plástico', 'plastic waste'), p('Humo', 'smoke'), p('Agua', 'water'), p('Árboles', 'trees')] }),
  chat('ambiente', 'impacto', 'Asistente de impacto ambiental', 'Matrices de impacto, planes de manejo y normativa.', 'Eres un ingeniero ambiental.', [
    { label: 'Matriz de impacto vial', description: 'Matriz tipo Conesa simplificada.', prompt: 'Elabora una matriz de impacto ambiental simplificada para pavimentar 2 km de vía rural.\nRequisitos obligatorios:\n- Tabla Markdown con estas 4 columnas: | Actividad | Componente | Calificación | Medida de manejo |\n- Cubre las actividades: desmonte, movimiento de tierras y asfaltado.\n- Cubre los componentes: agua, aire, suelo, fauna y comunidad.\n- Usa solo Alta, Media o Baja en Calificación.' },
    { label: 'Residuos de construcción', description: 'Plan de manejo por tipo de residuo.', prompt: 'Propón un plan de manejo de residuos para remodelar un apartamento de 80 m².\nRequisitos obligatorios:\n- Tabla Markdown con estas 3 columnas: | Tipo de residuo | Almacenamiento | Disposición final |\n- Incluye exactamente estas 5 filas: escombros, madera, metales, plásticos y residuos peligrosos (pinturas y solventes).' },
    { label: 'Huella de carbono', description: 'Cálculo para una oficina pequeña.', prompt: 'Estima la huella de carbono mensual de una oficina de 12 personas que consume 1.800 kWh de electricidad y 40 galones de gasolina.\nResponde en 4 secciones numeradas:\n1. Factores de emisión usados (indica que son aproximados).\n2. Cálculo por fuente.\n3. Total mensual en kg de CO2e.\n4. Exactamente 3 medidas de reducción.' },
  ]),

  vision('cocina', 'ingredientes', 'Identificador de platos e ingredientes', 'Reconoce alimentos a partir de una foto.', 'comida', { type: 'classify', guide: 'cocina' }),
  vision('cocina', 'conteo-ingredientes', 'Contador de porciones', 'Marca una empanada, galleta o fruta y cuenta cuántas hay.', ['galletas', 'comida'], { type: 'exemplar', unit: 'porciones' }),
  vision('cocina', 'emplatado', 'Localizador de ingredientes', 'Pregunta dónde está cada ingrediente en la mesa.', 'comida', { type: 'prompt', prompts: [p('Arroz', 'rice'), p('Verduras', 'vegetables'), p('Carne', 'meat'), p('Salsa', 'sauce'), p('Plato', 'a plate')] }),
  chat('cocina', 'chef', 'Chef local y sustituciones', 'Recetas, reemplazos de ingredientes y escalado de porciones.', 'Eres un chef profesional.', [
    { label: 'Receta con lo que hay', description: 'Arroz, huevo, tomate y cebolla.', prompt: 'Tengo arroz cocido del día anterior, 3 huevos, 2 tomates, media cebolla y queso. Dame una receta para 2 personas en menos de 20 minutos, con cantidades y pasos numerados.' },
    { label: 'Sustituir la mantequilla', description: 'Opciones para una torta.', prompt: 'Mi receta de torta lleva 200 g de mantequilla. ¿Con qué la sustituyo si no tengo? Dame 3 opciones con la cantidad exacta de cada una y cómo cambia la textura.' },
    { label: 'Escalar de 4 a 25 porciones', description: 'Conversión con ajuste de sal y tiempos.', prompt: 'Escala esta receta de 4 a 25 porciones y avísame qué no se debe multiplicar en proporción exacta (sal, especias, tiempos de horno):\n- 500 g de pechuga de pollo\n- 1 taza de crema de leche\n- 2 dientes de ajo\n- 1 cucharadita de sal\n- 200 g de champiñones' },
  ]),
  audio('cocina', 'notas-cocina', 'Notas de cocina por voz', 'Dicta recetas o pedidos con las manos ocupadas.', 'transcribe', [
    { sample: 'cocinaPedido', label: 'Pedido del turno', description: 'Nota de voz en español con cantidades y temperaturas.', language: 'es' },
  ]),
  vision('cocina', 'etiquetas', 'Lector de etiquetas', 'Extrae ingredientes y fechas de vencimiento de un empaque.', 'documento', { type: 'ocr', post: 'text' }),

  vision('legal', 'ocr', 'Escáner de documentos (OCR)', 'Extrae el texto de contratos, actas o cartas sin subirlos a internet.', 'documento', { type: 'ocr', post: 'text' }),
  chat('legal', 'contratos', 'Revisor privado de contratos', 'Pega o adjunta un contrato y detecta riesgos. Todo queda en tu equipo.', 'Eres un asistente legal que revisa contratos, señala cláusulas riesgosas, obligaciones y plazos. Aclara que no sustituyes a un abogado.', [
    { label: 'Revisar un arrendamiento', description: 'Contrato corto con cláusulas desfavorables.', prompt: 'Revisa este contrato desde el punto de vista del arrendatario.\nResponde en exactamente 2 secciones:\n1. Obligaciones de cada parte (arrendador y arrendatario).\n2. Cláusulas riesgosas: cita el número de cada cláusula riesgosa y propón una redacción alternativa.\n\nCONTRATO DE ARRENDAMIENTO DE VIVIENDA\n1. El arrendador entrega en arriendo el apartamento 302 por un canon mensual de $1.800.000, pagadero los primeros cinco días de cada mes.\n2. Duración: 12 meses, prorrogables automáticamente.\n3. El incumplimiento de un solo pago faculta al arrendador para dar por terminado el contrato sin preaviso y cobrar una multa equivalente a tres cánones.\n4. Todas las reparaciones, incluidas las estructurales, corren por cuenta del arrendatario.\n5. El arrendador podrá ingresar al inmueble en cualquier momento sin previo aviso.\n6. El depósito de $3.600.000 no será reembolsable.' },
    { label: 'Cláusula de confidencialidad', description: 'Para un contrato de servicios.', prompt: 'Redacta una cláusula de confidencialidad para un contrato de prestación de servicios de desarrollo de software.\nDebe incluir explícitamente estos 4 numerales:\n1. Definición de información confidencial.\n2. Excepciones.\n3. Vigencia de 2 años tras la terminación.\n4. Consecuencias del incumplimiento.' },
    { label: 'Plazos de un acta', description: 'Extraer fechas y responsables.', prompt: 'Extrae todos los compromisos de esta acta en una tabla Markdown con exactamente estas 3 columnas: | Compromiso | Responsable | Fecha límite |\n\nEn la reunión del 10 de febrero se acordó que la constructora entregará el cronograma ajustado el 17 de febrero; la interventoría revisará los planos estructurales antes del 24 de febrero y el contratante pagará el segundo anticipo dentro de los 10 días hábiles siguientes a la aprobación del informe de avance.' },
  ]),
  audio('legal', 'audiencias', 'Actas de audiencias y reuniones', 'Transcribe distinguiendo quién habla y cuántas personas participan.', 'transcribe', [
    { sample: 'audienciaReunion', label: 'Reunión de obra (2 personas)', description: 'Acuerdos de entrega en español entre contratante y contratista.', language: 'es' },
    { sample: 'conversacion', label: 'Entrevista en inglés', description: 'Conversación de 50 s entre dos personas.', language: 'en' },
  ], true),
  vision('legal', 'anonimizar', 'Anonimizador de rostros', 'Difumina rostros antes de compartir fotos o videos como evidencia.', 'gente', { type: 'face', effect: 'blur' }),
  vision('legal', 'placas', 'Lector de placas y rótulos', 'Lee placas, señales y rótulos presentes en una foto o video.', 'documento', { type: 'ocr', post: 'plate' }),
  chat('legal', 'traductor-legal', 'Traductor legal y técnico', 'Traducción formal de textos jurídicos.', 'You are a professional legal translator. Use formal legal register and preserve original numbering and structure.', [
    { label: 'Cláusula de pago → inglés', description: 'Registro jurídico formal.', prompt: 'El arrendatario deberá pagar el canon dentro de los primeros cinco (5) días calendario de cada mes. La mora causará intereses a la tasa máxima legal permitida.', target: 'inglés' },
    { label: 'Poder especial → inglés', description: 'Conserva la numeración.', prompt: '1. Otorgo poder especial, amplio y suficiente a la abogada María Pérez para que me represente ante el Juzgado Civil del Circuito.\n2. La apoderada queda facultada para conciliar, recibir, desistir y sustituir.', target: 'inglés' },
    { label: 'Indemnity clause → español', description: 'Del inglés contractual al español.', prompt: 'The Contractor shall indemnify and hold harmless the Owner from any claims, damages or losses arising out of the performance of the Work, except to the extent caused by the negligence of the Owner.', target: 'español' },
  ], true),

  chat('lenguaje', 'chat', 'Chat local privado', 'Conversa con un modelo que corre en tu navegador.', 'Eres un asistente útil.', [
    { label: 'Correo para reprogramar', description: 'Correo formal con contexto completo.', prompt: 'Escribe un correo formal y breve a la ingeniera Laura Gómez para reprogramar la visita de obra del jueves 9 a.m. al viernes 2 p.m., porque el proveedor de concreto aplazó la entrega. Ofrece una alternativa y cierra con cortesía.' },
    { label: 'IA local explicada', description: 'Para alguien sin formación técnica.', prompt: 'Explícale a una persona sin formación técnica, en 5 frases, qué significa que esta inteligencia artificial corra en su navegador y por qué sus archivos no salen del equipo.' },
    { label: 'Plan de estudio', description: 'Plan semanal concreto.', prompt: 'Hazme un plan de 4 semanas, 1 hora diaria, para aprender Excel desde cero hasta tablas dinámicas, con un ejercicio práctico por semana.' },
  ]),
  chat('lenguaje', 'traductor', 'Traductor multilingüe', 'Traduce entre español, inglés, portugués, francés y más.', 'You are a professional translator. Preserve meaning and tone accurately.', [
    { label: 'Indicaciones de viaje → inglés', description: 'Frases útiles en un viaje.', prompt: 'Disculpe, ¿dónde queda la estación de tren más cercana? Necesito llegar al aeropuerto antes de las seis de la tarde.', target: 'inglés' },
    { label: 'Mensaje a un cliente → portugués', description: 'Tono profesional.', prompt: 'Hola Ana, te confirmo que el pedido sale mañana por transportadora y debería llegar el lunes. Te envío la guía de seguimiento apenas la tenga.', target: 'portugués' },
    { label: 'Product email → español', description: 'Del inglés al español.', prompt: 'Thanks for your order! Your package has shipped and should arrive within 3 to 5 business days. If anything looks wrong, just reply to this email.', target: 'español' },
  ], true),
  audio('lenguaje', 'transcriptor', 'Transcriptor con hablantes', 'Audio o micrófono a texto con separación por persona.', 'transcribe', [
    { sample: 'audienciaReunion', label: 'Reunión en español (2 personas)', description: 'Acuerdos de entrega de una obra.', language: 'es' },
    { sample: 'conversacion', label: 'Entrevista en inglés', description: 'Conversación de 50 s entre dos personas.', language: 'en' },
  ], true),
  audio('lenguaje', 'dictado', 'Dictado rápido', 'Convierte una nota de voz en texto.', 'transcribe', [
    { sample: 'dictadoNota', label: 'Recordatorio de trabajo', description: 'Nota de voz en español con horas y tareas.', language: 'es' },
  ]),
  audio('lenguaje', 'sonidos', 'Detector de sonidos', 'Identifica alarmas, voces, música, motores y 500 sonidos más.', 'sounds', [
    { sample: 'sonidosEntorno', label: 'Voz, música y alarma telefónica', description: 'Clip de 17 s con voz, sintetizador, piano y alarma telefónica.' },
    { sample: 'conversacion', label: 'Conversación', description: 'Voz continua de dos personas.' },
  ]),
  chat('lenguaje', 'redactor', 'Resumen y redacción', 'Resume, corrige y reescribe textos.', 'Eres un editor de textos. Resumes y corriges conservando el sentido.', [
    { label: 'Corregir un mensaje', description: 'Ortografía y puntuación.', prompt: 'Corrige la ortografía y la puntuación sin cambiar el tono, y luego lista los errores corregidos:\n\nhola a todos haber si nos vemos mas tarde para revisar el informe, aun no e recibido los datos de ventas asi que porfavor envienlos antes de las 3' },
    { label: 'Resumir en 3 puntos', description: 'Texto incluido en el ejemplo.', prompt: 'Resume este texto en 3 viñetas de máximo 15 palabras cada una:\n\nLa alcaldía anunció que desde el 1 de marzo la recolección de residuos aprovechables pasará a hacerse los martes y viernes. Los residuos orgánicos se seguirán recogiendo a diario. Los usuarios deberán separar en bolsa blanca el papel, cartón, plástico y vidrio limpios, y en bolsa verde los restos de comida. Quienes no separen podrán recibir una multa después de un periodo pedagógico de dos meses.' },
    { label: 'Hacerlo más formal', description: 'Reescritura para un correo laboral.', prompt: 'Reescribe este mensaje con un tono profesional y cordial para enviarlo a un jefe:\n\nOye, no voy a poder llegar mañana temprano porque tengo cita médica, llego como a las 11, ¿listo?' },
  ]),

  vision('diaria', 'objetos', 'Detector de objetos', 'Toma una foto o usa la cámara para saber qué hay.', ['calle', 'obra', 'perro'], { type: 'detect' }),
  vision('diaria', 'buscador', 'Encuentra lo que describas', 'Escribe "llaves" o "taza roja" (en inglés) y lo resalta.', 'perro', { type: 'prompt', prompts: [p('Perro', 'a dog'), p('Persona', 'a person'), p('Llaves', 'keys'), p('Celular', 'a mobile phone'), p('Zapatos', 'shoes')] }),
  vision('diaria', 'fondo', 'Desenfoque de fondo', 'Retrato con fondo difuminado, como en videollamadas.', 'persona', { type: 'people-mask', effect: 'blur' }),
  vision('diaria', 'croma', 'Fondo virtual', 'Reemplaza el fondo por un color sin pantalla verde.', 'persona', { type: 'people-mask', effect: 'replace' }),
  vision('diaria', 'recibos', 'Lector de recibos', 'Lee un recibo y suma los valores encontrados.', 'documento', { type: 'ocr', post: 'total' }),
  vision('diaria', 'ejercicio', 'Contador de repeticiones', 'Cuenta sentadillas con la cámara o un video.', 'gente', { type: 'pose', mode: 'repeticiones' }),
  vision('diaria', 'personas', 'Contador de rostros', 'Cuántas caras hay en la foto del grupo.', 'gente', { type: 'face', effect: 'count' }),

  vision('agro', 'semillero', 'Plántulas en bandeja', 'Fotografía el semillero desde arriba para contar grupos de hojas verdes separados y medir su cobertura.', 'semillero', { type: 'pixels', mode: 'seedlings' }, ['brotes', 'vivero']),
  vision('agro', 'germinacion', 'Tasa de germinación', 'Lee un registro con «Total: 120» y «Brotes: 96» en líneas separadas y calcula el porcentaje germinado.', 'siembra', { type: 'ocr', post: 'germination' }, ['semillas', 'siembra', 'OCR']),
  vision('agro', 'ganado', 'Recuento de ganado', 'Cuenta vacas, ovejas y caballos visibles por especie en cada fotograma. No suma animales entre tomas.', 'ganado', { type: 'detect', classes: [CLASS.cow, CLASS.sheep, CLASS.horse] }, ['bovinos', 'ovinos']),
  vision('agro', 'floracion', 'Mapa de floración', 'Resalta zonas con flores, pétalos u hojas. Compara el área visible, no el número de flores.', 'planta', { type: 'prompt', prompts: [p('Flor', 'a flower'), p('Pétalos', 'yellow petals'), p('Hojas', 'green leaves')] }),
  chat('agro', 'riego', 'Plan de riego por sectores', 'Organiza turnos según caudal, tiempo disponible y superficie. Distingue datos medidos y supuestos.',
    'Planifica turnos de riego. Pide los datos que falten, muestra las unidades y contrasta el consumo con el agua disponible. No inventes las necesidades del cultivo.',
    professionalExamples.riego),

  vision('foto', 'exposicion', 'Avisos de exposición', 'Localiza luces casi blancas y sombras casi negras y mide qué parte de la imagen ocupan.', 'persona', { type: 'pixels', mode: 'exposure' }, ['clipping', 'contraste']),
  vision('foto', 'paleta', 'Paleta de color', 'Extrae hasta cinco tonos dominantes, con sus códigos HEX y el porcentaje de cada grupo.', 'planta', { type: 'pixels', mode: 'palette' }, ['RGB', 'diseño']),
  vision('foto', 'tercios', 'Regla de los tercios', 'Compara el centro de cada rostro con el cruce más cercano de la cuadrícula de composición.', 'persona', { type: 'face', effect: 'thirds' }, ['retrato', 'encuadre']),
  vision('foto', 'espacio-titulo', 'Espacio para titulares', 'Mide cuánto ocupa la persona en cada lateral del retrato para decidir dónde poner texto.', 'portada', { type: 'people-mask', effect: 'stats' }, ['portada', 'silueta', 'espacio negativo']),
  chat('foto', 'lista-tomas', 'Lista de tomas', 'Convierte un encargo en una secuencia de planos con iluminación, encuadre y tiempos.',
    'Prepara una lista de tomas realizable con el equipo indicado. Para cada plano incluye sujeto, luz, encuadre y minutos. Respeta el tiempo total.',
    professionalExamples['lista-tomas']),

  vision('logistica', 'bultos', 'Conteo de cajas por patrón', 'Marca una caja completa para localizar las iguales en una vista cenital y calcular su costo conjunto.', 'bultos', { type: 'exemplar', unit: 'cajas' }, ['paquetes', 'almacén']),
  vision('logistica', 'peso-volumetrico', 'Peso volumétrico', 'Lee dimensiones en cm y peso en kg de una guía. Compara el peso real con el volumétrico usando el divisor 5000.', 'guia', { type: 'ocr', post: 'shipping' }, ['envíos', 'flete', 'OCR']),
  vision('logistica', 'inventario', 'Inventario por referencia', 'Suma cantidades repetidas y cuenta referencias en listas impresas con una fila «SKU 103: 24» por registro.', 'inventario', { type: 'ocr', post: 'inventory' }, ['bodega', 'existencias', 'OCR']),
  vision('logistica', 'flota', 'Paso de vehículos pesados', 'Traza una línea en el video de acceso y exporta los cruces de camiones y buses por sentido.', 'trafico', { type: 'detect', classes: [truck, bus], line: true }, ['flota', 'CSV', 'despacho']),
  chat('logistica', 'despachos', 'Secuencia de entregas', 'Ordena paradas con horarios, tiempos de viaje y descarga. Identifica ventanas incompatibles.',
    'Organiza una ruta de reparto con horas de salida, llegada, espera y descarga. No inventes distancias, tráfico ni tiempos de viaje. Señala si alguna entrega es inviable.',
    professionalExamples.despachos),

  vision('educacion', 'tiempo-lectura', 'Tiempo de lectura en clase', 'Cuenta palabras de una página impresa y estima la duración a dos ritmos de lectura.', 'lectura', { type: 'ocr', post: 'reading' }, ['docencia', 'OCR']),
  vision('educacion', 'completar', 'Ejercicio de palabras faltantes', 'Convierte una lectura impresa en una ficha con huecos por línea. Descarga el ejercicio y la clave docente por separado.', 'lectura', { type: 'ocr', post: 'cloze' }, ['vocabulario', 'cloze', 'OCR']),
  vision('educacion', 'cronologia', 'Línea de tiempo', 'Ordena apuntes impresos con un año de cuatro cifras al inicio de cada fila y calcula el intervalo entre extremos.', 'historia', { type: 'ocr', post: 'timeline' }, ['fechas', 'historia', 'OCR']),
  chat('educacion', 'rubrica', 'Rúbrica para proyectos', 'Define criterios observables y niveles de logro para explicar cómo se evaluará una actividad.',
    'Diseña rúbricas breves para docentes. Usa criterios observables, diferencia los niveles con ejemplos y no evalúes personas reales.',
    professionalExamples.rubrica),
  chat('educacion', 'repaso', 'Tarjetas de repaso', 'Transforma apuntes en preguntas y respuestas cortas para practicar sin consultar el texto.',
    'Crea tarjetas numeradas con una pregunta en el anverso y una respuesta en el reverso. Usa solo el material suministrado, sin inventar información.',
    professionalExamples.repaso),
]

export const toolModels = (tool: Tool): ModelId[] => {
  if (tool.kind === 'chat') return []
  if (tool.kind === 'audio') {
    if (tool.task === 'sounds') return ['yamnet']
    return tool.diarize ? ['vad', 'whisperTiny', 'speaker'] : ['vad', 'whisperTiny']
  }
  const models: Record<VisionTask['type'], ModelId[]> = {
    detect: ['yolox'], prompt: ['clipseg'], exemplar: [], measure: [], depth: ['depth'], classify: ['classifier'],
    plant: ['plant'], 'people-mask': ['selfie'], street: ['street'], pose: ['yolox', 'pose'], face: ['face'], ocr: ['ocr'], pixels: [],
  }
  return models[tool.task.type]
}

export const searchTools = (query: string) => matchTools(TOOLS, query, (tool) => AREAS.find((area) => area.id === tool.area)!.name)
