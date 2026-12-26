import { nms, type Box, type Detection, type Point } from '../lib/geometry'
import { full, IMAGENET, letterboxToTensor, resizeToTensor, softmax, topK, type Frame } from '../lib/image'
import { decodeYolox } from '../lib/yolox'
import { fetchText, Net, once } from './runtime'

export async function loadDetector() {
  const net = await once('yolox', () => Net.load('yolox'))
  return async (frame: Frame, threshold = 0.35): Promise<Detection[]> => {
    const { data, ratio } = letterboxToTensor(frame, 416, 114, { layout: 'nhwc', bgr: true })
    const [out] = await net.run([{ data, shape: [1, 416, 416, 3] }])
    return decodeYolox(out, 416, ratio, threshold)
  }
}

export async function loadClassifier() {
  const net = await once('classifier', () => Net.load('classifier'))
  const labels = (await fetchText('classifier', 'labels')).trim().split('\n').slice(1)
  return async (frame: Frame, k = 5) => {
    const side = Math.min(frame.width, frame.height)
    const crop = { x: (frame.width - side) / 2, y: (frame.height - side) / 2, w: side, h: side }
    const data = resizeToTensor(frame, crop, 224, 224, { layout: 'nhwc', mean: [127, 127, 127], std: [128, 128, 128] })
    const [scores] = await net.run([{ data, shape: [1, 224, 224, 3] }])
    return topK(scores, k).map((t) => ({ label: labels[t.index], score: t.score }))
  }
}

export async function loadPlantIdentifier() {
  const net = await once('plant', () => Net.load('plant'))
  const names: Record<string, string> = JSON.parse(await fetchText('plant', 'species'))
  const ordered = Object.keys(names).sort().map((id) => names[id])
  return async (frame: Frame, k = 5) => {
    const side = Math.min(frame.width, frame.height)
    const crop = { x: (frame.width - side) / 2, y: (frame.height - side) / 2, w: side, h: side }
    const data = resizeToTensor(frame, crop, 224, 224, { layout: 'nchw', ...IMAGENET })
    const [logits] = await net.run([{ data, shape: [1, 3, 224, 224] }])
    return topK(softmax(logits), k).map((t) => ({ label: ordered[t.index], score: t.score }))
  }
}

export interface ClassMap {
  width: number
  height: number
  classes: Uint8Array
}

function argmaxMap(scores: Float32Array, width: number, height: number, classes: number, planar: boolean): ClassMap {
  const out = new Uint8Array(width * height)
  for (let i = 0; i < out.length; i++) {
    let best = 0
    let bestScore = -Infinity
    for (let c = 0; c < classes; c++) {
      const score = scores[planar ? c * out.length + i : i * classes + c]
      if (score > bestScore) {
        bestScore = score
        best = c
      }
    }
    out[i] = best
  }
  return { width, height, classes: out }
}

export async function loadSelfieSegmenter() {
  const net = await once('selfie', () => Net.load('selfie'))
  return async (frame: Frame) => {
    const data = resizeToTensor(frame, full(frame), 256, 256, { layout: 'nhwc', mean: [127.5, 127.5, 127.5], std: [127.5, 127.5, 127.5] })
    const [out] = await net.run([{ data, shape: [1, 256, 256, 3] }])
    return argmaxMap(out, 256, 256, 6, false)
  }
}

export async function loadStreetSegmenter() {
  const net = await once('street', () => Net.load('street'))
  return async (frame: Frame) => {
    const data = resizeToTensor(frame, full(frame), 1024, 1024, { layout: 'nchw', ...IMAGENET })
    const [out] = await net.run([{ data, shape: [1, 3, 1024, 1024] }])
    return argmaxMap(out, 128, 128, 19, true)
  }
}

export interface DepthMap {
  width: number
  height: number
  /** Relative inverse depth normalised to 0 (far) … 1 (near). */
  values: Float32Array
}

export async function loadDepth() {
  const net = await once('depth', () => Net.load('depth'))
  return async (frame: Frame): Promise<DepthMap> => {
    const data = resizeToTensor(frame, full(frame), 686, 518, { layout: 'nchw', ...IMAGENET })
    const [out] = await net.run([{ data, shape: [1, 3, 518, 686] }])
    let min = Infinity
    let max = -Infinity
    for (const v of out) {
      min = Math.min(min, v)
      max = Math.max(max, v)
    }
    return { width: 686, height: 518, values: out.map((v) => (v - min) / (max - min || 1)) }
  }
}

export interface Keypoint extends Point {
  score: number
}

export async function loadPose() {
  const net = await once('pose', () => Net.load('pose'))
  return async (frame: Frame, person: Box): Promise<Keypoint[]> => {
    let w = person.w * 1.25
    let h = person.h * 1.25
    if (w / h > 0.75) h = w / 0.75
    else w = h * 0.75
    const crop = { x: person.x + person.w / 2 - w / 2, y: person.y + person.h / 2 - h / 2, w, h }
    const data = resizeToTensor(frame, crop, 192, 256, { layout: 'nchw', ...IMAGENET })
    const [xs, ys] = await net.run([{ data, shape: [1, 3, 256, 192] }])
    return Array.from({ length: 17 }, (_, k) => {
      const x = topK(xs.subarray(k * 384, (k + 1) * 384), 1)[0]
      const y = topK(ys.subarray(k * 512, (k + 1) * 512), 1)[0]
      return { x: crop.x + (x.index / 2 / 192) * w, y: crop.y + (y.index / 2 / 256) * h, score: Math.min(x.score, y.score) }
    })
  }
}

export async function loadFaceDetector() {
  const net = await once('face', () => Net.load('face'))
  return async (frame: Frame, threshold = 0.6): Promise<Detection[]> => {
    const { data, ratio } = letterboxToTensor(frame, 640, 0, { layout: 'nchw', bgr: true })
    const out = await net.run([{ data, shape: [1, 3, 640, 640] }])
    const faces: Detection[] = []
    ;[8, 16, 32].forEach((stride, level) => {
      const cls = out[level]
      const obj = out[3 + level]
      const box = out[6 + level]
      const cells = 640 / stride
      for (let i = 0; i < cells * cells; i++) {
        const score = Math.sqrt(Math.min(1, Math.max(0, cls[i])) * Math.min(1, Math.max(0, obj[i])))
        if (score < threshold) continue
        const cx = ((i % cells) + box[i * 4]) * stride
        const cy = (Math.floor(i / cells) + box[i * 4 + 1]) * stride
        const w = Math.exp(box[i * 4 + 2]) * stride
        const h = Math.exp(box[i * 4 + 3]) * stride
        faces.push({ x: (cx - w / 2) / ratio, y: (cy - h / 2) / ratio, w: w / ratio, h: h / ratio, score, classId: 0 })
      }
    })
    return nms(faces, 0.3)
  }
}
