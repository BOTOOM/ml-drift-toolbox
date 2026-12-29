import type { ChatExample } from './catalog'

export const professionalExamples = {
  riego: [
    {
      label: 'Repartir el agua disponible',
      description: 'Tres bancales, un depósito de 300 L y un caudal medido.',
      prompt: 'Tengo 300 L para tres bancales iguales de 5 m². Riego uno a la vez a 10 L/min y quiero repartir toda el agua por igual. Calcula los litros por bancal, los litros por m² y la duración de cada turno. Comprueba la suma final.',
    },
    {
      label: 'Programar dos sectores',
      description: 'Turnos entre las 6:00 y las 7:00 con cambio de manguera.',
      prompt: 'La huerta abre de 6:00 a 7:00. El sector norte necesita 15 minutos de riego y el sur 25. Mover la manguera toma 5 minutos sin consumir agua. Con un caudal de 8 L/min, prepara una tabla de inicio, fin y litros por sector. ¿Cuánto tiempo sobra?',
    },
    {
      label: 'Registro semanal de riego',
      description: 'Plantilla para cotejar consumo y lluvia en cuatro parcelas.',
      prompt: 'Diseña una hoja de registro para cuatro parcelas de 20 m², identificadas de A a D. Incluye fecha, parcela, lluvia en mm, caudal en L/min, duración y litros usados. Completa una fila de ejemplo: lunes, parcela A, 2 mm de lluvia y riego de 12 minutos a 5 L/min. No inventes los demás datos.',
    },
  ],
  'lista-tomas': [
    {
      label: 'Catálogo de cerámica',
      description: 'Seis tazas, una ventana y 30 minutos de sesión.',
      prompt: 'Tengo 30 minutos, un móvil y una ventana para fotografiar seis tazas de cerámica para una tienda. Necesito una foto frontal por taza y una de conjunto. Ordena las tomas en una tabla e incluye preparación, posición respecto a la luz y minutos por bloque.',
    },
    {
      label: 'Retratos al atardecer',
      description: 'Cinco composiciones verticales con un objetivo de 50 mm.',
      prompt: 'Planea cinco retratos verticales de una persona para un cartel de teatro en un parque. Tengo 20 minutos antes de la puesta del sol, un objetivo de 50 mm y no tengo flash. Propón encuadre, dirección de la luz y tiempo para cada toma. Reserva espacio a la izquierda para el título.',
    },
    {
      label: 'Reportaje de panadería',
      description: 'Cuatro fotos horizontales para contar un proceso.',
      prompt: 'En una panadería junto a una ventana tengo 40 minutos. Ya hay masa, panes formados y panes recién horneados. Cuenta el proceso en cuatro fotos horizontales para una revista. Indica plano, acción, luz y tiempo de cada toma. No se pueden mostrar caras.',
    },
  ],
  despachos: [
    {
      label: 'Comprobar una hora límite',
      description: 'Dos paradas con descarga y una entrega antes de las 9:00.',
      prompt: 'Salgo a las 8:00. Hasta A son 20 minutos y de A a B, 30 minutos. La descarga en cada parada dura 15 minutos. ¿Finalizo ambas descargas antes de las 9:00? Muestra las horas de llegada y salida y calcula a qué hora debería arrancar para acabar a las 9:00.',
    },
    {
      label: 'Ordenar ventanas de recepción',
      description: 'Elegir el orden de reparto y calcular las esperas.',
      prompt: 'El cliente A recibe de 9:00 a 10:00 y B de 8:00 a 9:00. Salgo a las 7:40, cada trayecto entre dos puntos dura 20 minutos y cada descarga, 10. Compara los dos órdenes posibles con una tabla de llegada, espera y fin de descarga. Recomienda el que cumple ambos horarios.',
    },
    {
      label: 'Informe de retrasos',
      description: 'Comparar las horas prometidas con las llegadas reales.',
      prompt: 'Estos son mis despachos de hoy: A prometido a las 8:30, llegada 8:25; B prometido a las 9:20, llegada 9:32; C prometido a las 10:00, llegada 10:00. Crea una tabla con minutos de adelanto o retraso y calcula el porcentaje de entregas puntuales. Llegar antes también cuenta como puntual.',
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
