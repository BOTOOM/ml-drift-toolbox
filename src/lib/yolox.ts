import { nms, type Detection } from './geometry'

export const YOLOX_STRIDES = [8, 16, 32]

/** Decodes raw YOLOX output [N,85] into boxes in source-image pixels. `ratio` is the letterbox scale. */
export function decodeYolox(
  data: Float32Array,
  inputSize: number,
  ratio: number,
  scoreThreshold: number,
  nmsThreshold = 0.45,
  numClasses = 80,
): Detection[] {
  const stride = numClasses + 5
  const found: Detection[] = []
  let row = 0
  for (const s of YOLOX_STRIDES) {
    const cells = inputSize / s
    for (let gy = 0; gy < cells; gy++) {
      for (let gx = 0; gx < cells; gx++, row++) {
        const o = row * stride
        const obj = data[o + 4]
        if (obj < scoreThreshold) continue
        let best = 0
        for (let c = 1; c < numClasses; c++) if (data[o + 5 + c] > data[o + 5 + best]) best = c
        const score = obj * data[o + 5 + best]
        if (score < scoreThreshold) continue
        const w = (Math.exp(data[o + 2]) * s) / ratio
        const h = (Math.exp(data[o + 3]) * s) / ratio
        const x = ((data[o] + gx) * s) / ratio - w / 2
        const y = ((data[o + 1] + gy) * s) / ratio - h / 2
        found.push({ x, y, w, h, score, classId: best })
      }
    }
  }
  return nms(found, nmsThreshold)
}
