import type { ChatExample } from './catalog'

export const professionalExamples = {
  riego: [
    {
      label: 'Instrucciones para el turno',
      description: 'Pasos de apertura, control y cierre del riego.',
      prompt: 'Redacta una guía breve para el equipo de riego basada en el plan adjunto. Distingue los pasos antes de abrir el agua, durante el turno y al cerrar. Conserva las unidades del plan.',
    },
    {
      label: 'Comprobar el caudal',
      description: 'Cómo contrastar el plan con las condiciones reales.',
      prompt: 'Prepara una lista de comprobación para verificar el caudal en campo con un recipiente graduado y un cronómetro. Explica qué registrar si cambia la presión, sin modificar el plan.',
    },
    {
      label: 'Registro semanal de riego',
      description: 'Formato de seguimiento sin completar datos desconocidos.',
      prompt: 'Diseña una hoja de registro semanal con fecha, parcela, lluvia, caudal, duración y litros. Usa solo las mediciones del plan en la primera fila y deja en blanco lo que falte.',
    },
  ],
  'lista-tomas': [
    {
      label: 'Luz de ventana',
      description: 'Consejos de iluminación para un espacio interior.',
      prompt: 'Tomando la lista de tomas como referencia, sugiere cómo orientar el sujeto respecto a una ventana y cómo evitar reflejos con un móvil. No agregues planos ni tiempos al plan.',
    },
    {
      label: 'Composición de cartel',
      description: 'Encuadre vertical con espacio para un título.',
      prompt: 'Adapta el encuadre de las tomas individuales a un cartel vertical. Describe la posición del sujeto, la dirección de la luz y el espacio para un título a la izquierda.',
    },
    {
      label: 'Secuencia editorial',
      description: 'Una historia visual sin revelar identidades.',
      prompt: 'Propón un hilo narrativo para la sesión calculada. Alterna planos generales y detalles, evita caras reconocibles y respeta el número de tomas. No vuelvas a calcular las duraciones.',
    },
  ],
  despachos: [
    {
      label: 'Resumen operativo',
      description: 'Un mensaje claro para el equipo de reparto.',
      prompt: 'Convierte el resultado de la calculadora en una nota operativa de tres líneas para el equipo de reparto. Conserva los horarios y señala si hay retrasos o riesgos explícitos.',
    },
    {
      label: 'Aviso al cliente',
      description: 'Un mensaje breve sin inventar compromisos.',
      prompt: 'Redacta un mensaje amable para el cliente B a partir del plan local. Indica solo lo confirmado, pide que valide la recepción y no prometas una nueva hora ni atribuyas causas.',
    },
    {
      label: 'Revisión de ruta',
      description: 'Preguntas para validar los datos de reparto.',
      prompt: 'Con el resultado del plan, prepara una lista de preguntas para el responsable de ruta sobre accesos, tiempos de espera y disponibilidad de descarga. No supongas respuestas ni cambies las cifras.',
    },
  ],
  rubrica: [
    {
      label: 'Exposición sobre el agua',
      description: 'Tres niveles de logro para una presentación de primaria.',
      prompt: 'Una clase de cuarto de primaria explicará el ciclo del agua en dos minutos con un dibujo. Crea una rúbrica en tabla con tres niveles de logro para secuencia de las etapas, uso del dibujo y claridad oral. Describe acciones observables con palabras que entienda la clase.',
    },
    {
      label: 'Puente de papel',
      description: 'Criterios de diseño, prueba y documentación en secundaria.',
      prompt: 'En secundaria cada equipo construye un puente de dos hojas de papel para salvar 20 cm y prueba cuántas monedas sostiene. Haz una rúbrica de cuatro criterios con tres niveles cada uno. Incluye cómo valorar el registro de pruebas y la explicación de una mejora aunque el puente falle.',
    },
    {
      label: 'Ensayo argumentativo',
      description: 'Distinguir opinión, evidencia y contraargumentos.',
      prompt: 'Prepara una rúbrica para un ensayo de 400 palabras sobre ampliar el transporte público. Distingue tres niveles para tesis, uso de evidencias y respuesta a un contraargumento. Añade un ejemplo breve de retroalimentación por criterio sin favorecer ninguna postura.',
    },
  ],
  repaso: [
    {
      label: 'Cambios de estado',
      description: 'Preguntas de ida y vuelta sobre evaporación y condensación.',
      prompt: 'Crea cuatro tarjetas de repaso, dos sobre el nombre del proceso y dos sobre el cambio de estado. Apuntes: la evaporación transforma el agua líquida en vapor. La condensación transforma el vapor en agua líquida. Separa cada pregunta de su respuesta.',
    },
    {
      label: 'Historia espacial',
      description: 'Recordar años y sucesos sin añadir datos externos.',
      prompt: 'Genera tres tarjetas para recordar las fechas de estos hitos: en 1957 se lanzó el Sputnik; en 1961 Yuri Gagarin viajó al espacio; en 1969 el Apolo 11 llegó a la Luna. Alterna preguntas que pidan un año con preguntas que pidan un suceso.',
    },
    {
      label: 'Área de un rectángulo',
      description: 'Repasar fórmula, unidades y un ejemplo resuelto.',
      prompt: 'Haz tres tarjetas, una de fórmula, una de unidades y una de aplicación. Apuntes: el área de un rectángulo es base por altura. Al medir ambos lados en metros, el área queda en metros cuadrados. Un rectángulo de 3 m por 2 m tiene 6 m². Incluye la operación en el reverso de la última tarjeta.',
    },
  ],
} satisfies Record<string, ChatExample[]>
