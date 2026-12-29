# ML Drift Toolbox

69 herramientas de análisis local en el navegador. Los modelos se ejecutan con [LiteRT.js](https://ai.google.dev/edge/litert/web) y
[LiteRT-LM](https://ai.google.dev/edge/litert-lm), cuyo backend de GPU es
[ML Drift](https://github.com/google-ai-edge/ml-drift). Las fotos, videos, audios y textos no salen del equipo.

**Demo:** https://botoom.github.io/ml-drift-toolbox/

## Áreas

Ingeniería civil, seguridad en el trabajo, mecatrónica, ambiental, cocina, legal y documentos, audio y lenguaje,
vida diaria, agricultura y ganadería, fotografía, logística y educación.

- **Visión:** conteo de tráfico con línea y velocidad, conteo de objetos a partir de un ejemplar (ladrillos, piezas),
  medición de distancias y áreas, profundidad, zonas restringidas, aforo, postura, rostros, OCR, fondo, especies
  vegetales y búsqueda por texto. Funcionan con fotos, video o cámara en vivo.
- **Audio:** transcripción con separación de hablantes y detector de sonidos.
- **Chat:** asistentes por área y traductor con un modelo de lenguaje local.

### Ejemplos para probar

Abre la herramienta y pulsa **Analizar** sobre la muestra. En los chats, elige una de las tres consultas de ejemplo.

**Secuencia de entregas**, **Plan de riego por sectores** y **Lista de tomas** incluyen tres calculadoras
editables por herramienta. Funcionan sin WebGPU, descarga de modelos ni chat. Cambia un dato para recalcular,
copia el plan o abre el asistente opcional para redactar con esos resultados.
En entregas, consulta el horario del plan local encima de los mensajes: el borrador del modelo puede confundir
las horas. Editar los datos, restablecerlos o cambiar de ejemplo cierra el chat y descarta su historial.

- Entregas: los 80 minutos de viaje y descarga exigen salir a las 07:40 para terminar a las 09:00.
- Riego: con 300 L para tres bancales de 5 m² a 10 L/min, cada uno recibe 100 L en 10 minutos.
- Fotografía: de 30 minutos, reserva 5 para preparar y 4 para la foto de conjunto. Quedan 3 min 30 s por cada una de las seis tomas.

| Área | Prueba con la muestra | Otras herramientas |
|---|---|---|
| Agricultura y ganadería | Plántulas: 12 grupos verdes separados. Germinación: 96 brotes de 120 semillas (80 %). | Recuento de ganado, mapa de floración y plan de riego. |
| Fotografía | Espacio para titulares: el tercio izquierdo tiene menos silueta. Paleta: descarga los tonos en HEX. | Avisos de exposición, regla de los tercios y lista de tomas. |
| Logística | Inventario: el SKU 103 suma 36 de las 64 unidades. Peso volumétrico: 60 × 40 × 30 cm ÷ 5000 = 14,4 kg. | Pulsa «Analizar» para contar las 10 cajas del ejemplo. Puedes cambiar el recuadro; en archivos propios marca una caja. |
| Educación | Línea de tiempo: cuatro hechos entre 1957 y 1990. Palabras faltantes: descarga el ejercicio sin respuestas y la clave docente por separado. | Tiempo de lectura, rúbricas y tarjetas de repaso. |

En **Rúbrica para proyectos** y **Tarjetas de repaso** puedes crear material en blanco o editar uno de tres
ejemplos por herramienta, sin modelo. Prueba los tres niveles de la exposición sobre el ciclo del agua o practica
con las cuatro tarjetas de cambios de estado. Descarga el TXT o CSV antes de salir: la edición no se guarda.
El chat opcional solo recibe lo que escribas o pegues allí y no modifica el material.

El reconocimiento de texto puede confundir dígitos u omitir filas. Usa una foto frontal y comprueba los datos.
Para el peso volumétrico verifica el divisor del transportista. El semillero cuenta manchas verdes, no distingue
plantas que se tocan. Semillero, exposición y paleta procesan los píxeles sin descargar modelos.

## Desarrollo

Requiere Node 24 y pnpm.

```bash
pnpm install
pnpm dev        # http://localhost:5173
pnpm typecheck
pnpm test
pnpm build
```

Cada push a `main` publica en GitHub Pages (`.github/workflows/deploy-pages.yml`).

## Qué esperar

- Usa Chrome o Edge recientes. El chat necesita WebGPU; la visión y el audio también funcionan en CPU (WASM).
- Los modelos se descargan de Hugging Face la primera vez (de menos de 1 MB a 2 GB) y quedan en la caché del
  navegador.
- La velocidad solo es fiable con cámara fija y la escala "píxeles por metro" calibrada.
- El conteo por ejemplar compara apariencia: funciona con objetos iguales, vistos a la misma escala y orientación.
- La búsqueda por texto (CLIPSeg) entiende inglés y es orientativa; no sirve como inspección de seguridad o
  estructural.
- El identificador de plantas solo conoce las 1081 especies de PlantNet-300K; con otras responde una equivocada, a veces
  con confianza alta.
- Los modelos de lenguaje pequeños se equivocan. Gemma 4 responde mejor, pero pide más GPU y memoria.

## Archivos de ejemplo (`public/samples`)

Las ilustraciones de cajas y semillero y las fichas de siembra, guía, inventario, lectura e historia son ejemplos
originales con datos de demostración. Los medios de Wikimedia Commons se recortaron o recomprimieron:

| Archivo | Origen y autor | Licencia |
|---|---|---|
| `gente.jpg`, `obra.jpg` | Fotos de Fons Heijnsbroek | CC0 |
| `persona.jpg`, `portada.jpg` | [Man with crossed arms](https://commons.wikimedia.org/wiki/File:Man_with_crossed_arms_(Unsplash).jpg), Warren Wong | CC0 |
| `ganado.jpg` | [Cow female black white](https://commons.wikimedia.org/wiki/File:Cow_female_black_white.jpg), Keith Weller/USDA | Dominio público |
| `planta.jpg` | [Yellow pot marigold 02](https://commons.wikimedia.org/wiki/File:Yellow_pot_marigold_02.jpg), Kryesmin | CC0 |
| `perro.jpg` | [Blonde dog in grass](https://commons.wikimedia.org/wiki/File:Blonde_dog_in_grass_(Unsplash).jpg), Razvan Antonescu | CC0 |
| `comida.jpg` | Amy's Indian Vegetable Korma | CC0 |
| `ladrillos.jpg` | A Red Brick Wall | CC0 |
| `grieta.jpg` | [A crack in the wall](https://commons.wikimedia.org/wiki/File:A_crack_in_the_wall_-_geograph.org.uk_-_5721178.jpg), Bob Harvey | CC BY-SA 2.0 |
| `trafico.webm` | [Street traffic](https://commons.wikimedia.org/wiki/File:Street_traffic.webm), youtube.com/user/Editor | CC BY 3.0 |
| `trafico-motos.webm` | [Saigon traffic](https://commons.wikimedia.org/wiki/File:Saigon_traffic.ogv), Der tomtomtom. Extracto de 0–10 s, recortado a 16:9 y recomprimido sin audio. | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| `paso-peatonal.webm` | [Diagonal crosswalk at Yonge and Dundas, Toronto](https://commons.wikimedia.org/wiki/File:DiagonalCrosswalkYongeDundas.webm), Raysonho @ Open Grid Scheduler / Grid Engine. Extracto de 23–35 s, reducido a 960×540 y recomprimido sin audio. | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `conversacion.mp3` | [Interview with Thomas Rivinius](https://commons.wikimedia.org/wiki/File:Interview_with_Thomas_Rivinius_about_the_discovery_of_the_nearest_black_hole.oga), acagastya | CC0 |

Cada modelo conserva su propia licencia (Apache-2.0, MIT, BSD-3-Clause y CC BY 4.0 para el de hablantes).
