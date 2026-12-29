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
      description: 'Aclarar una acción observable al explicar el ciclo del agua.',
      prompt: 'Un estudiante de cuarto explica el ciclo del agua con un dibujo. Reescribe «explica bien el ciclo» como una acción que pueda observar en su exposición. Sin valorar al profesor ni poner notas.',
    },
    {
      label: 'Puente de papel',
      description: 'Revisar cómo describir la prueba de carga.',
      prompt: 'Un equipo de secundaria construye un puente de papel de 20 cm. Mejora el descriptor «hace la prueba» para que indique cómo registra el equipo las monedas que resiste su puente.',
    },
    {
      label: 'Ensayo argumentativo',
      description: 'Dar retroalimentación sobre el uso de evidencias.',
      prompt: 'Un ensayo sobre ampliar el transporte público cita un dato pero no lo relaciona con su tesis. Redacta una pregunta que ayude al estudiante a explicar esa relación sin favorecer una postura.',
    },
  ],
  repaso: [
    {
      label: 'Cambios de estado',
      description: 'Precisar una pregunta sobre la evaporación.',
      prompt: 'En mi tarjeta «¿Qué pasa con el agua?», la respuesta es «Pasa de líquido a gas al evaporarse». Sugiere una pregunta más precisa sin revelar la respuesta.',
    },
    {
      label: 'Historia espacial',
      description: 'Dar una pista sin revelar la fecha.',
      prompt: 'Mi tarjeta pregunta «¿En qué año llegó el Apolo 11 a la Luna?». Fue en 1969, después del vuelo de Gagarin en 1961. Sugiere una pista basada en ese orden sin decir el año de la llegada.',
    },
    {
      label: 'Área de un rectángulo',
      description: 'Explicar las unidades de una respuesta.',
      prompt: 'Mi tarjeta pregunta por el área de un rectángulo de 3 m por 2 m. La respuesta es «3 m × 2 m = 6 m²». Explica en una frase por qué la unidad son metros cuadrados.',
    },
  ],
} satisfies Record<string, ChatExample[]>
