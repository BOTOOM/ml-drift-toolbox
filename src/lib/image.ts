export type Frame = HTMLCanvasElement

export function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  return canvas
}

export const context = (canvas: HTMLCanvasElement) => canvas.getContext('2d', { willReadFrequently: true })!

export interface TensorOptions {
  mean?: [number, number, number]
  std?: [number, number, number]
  /** 'nchw' = planar channels first, 'nhwc' = interleaved. */
  layout: 'nchw' | 'nhwc'
  bgr?: boolean
}

export const IMAGENET = {
  mean: [123.675, 116.28, 103.53] as [number, number, number],
  std: [58.395, 57.12, 57.375] as [number, number, number],
}

/** RGBA pixels to a float tensor, computing (value - mean) / std on the 0-255 scale. */
export function pixelsToTensor(rgba: Uint8ClampedArray, width: number, height: number, options: TensorOptions): Float32Array {
  const { mean = [0, 0, 0], std = [1, 1, 1], layout, bgr } = options
  const pixels = width * height
  const out = new Float32Array(pixels * 3)
  for (let i = 0; i < pixels; i++) {
    for (let c = 0; c < 3; c++) {
      const value = (rgba[i * 4 + (bgr ? 2 - c : c)] - mean[c]) / std[c]
      out[layout === 'nchw' ? c * pixels + i : i * 3 + c] = value
    }
  }
  return out
}

/** Stretches a region of the source to width×height and converts it to a tensor. */
export function resizeToTensor(
  source: CanvasImageSource,
  crop: { x: number; y: number; w: number; h: number },
  width: number,
  height: number,
  options: TensorOptions,
): Float32Array {
  const canvas = makeCanvas(width, height)
  const ctx = context(canvas)
  ctx.drawImage(source, crop.x, crop.y, crop.w, crop.h, 0, 0, width, height)
  return pixelsToTensor(ctx.getImageData(0, 0, width, height).data, width, height, options)
}

/** Keeps aspect ratio, anchors the image top-left and pads the rest with `fill`. */
export function letterboxToTensor(source: Frame, size: number, fill: number, options: TensorOptions) {
  const ratio = Math.min(size / source.width, size / source.height)
  const canvas = makeCanvas(size, size)
  const ctx = context(canvas)
  ctx.fillStyle = `rgb(${fill},${fill},${fill})`
  ctx.fillRect(0, 0, size, size)
  ctx.drawImage(source, 0, 0, source.width * ratio, source.height * ratio)
  return { ratio, data: pixelsToTensor(ctx.getImageData(0, 0, size, size).data, size, size, options) }
}

export const full = (frame: Frame) => ({ x: 0, y: 0, w: frame.width, h: frame.height })

export function softmax(logits: ArrayLike<number>): Float32Array {
  let max = -Infinity
  for (let i = 0; i < logits.length; i++) max = Math.max(max, logits[i])
  const out = new Float32Array(logits.length)
  let sum = 0
  for (let i = 0; i < logits.length; i++) sum += out[i] = Math.exp(logits[i] - max)
  for (let i = 0; i < out.length; i++) out[i] /= sum
  return out
}

export function topK(scores: ArrayLike<number>, k: number): { index: number; score: number }[] {
  return Array.from(scores, (score, index) => ({ index, score }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
}

/** Maps t∈[0,1] to an indigo→cyan→lime→amber colour ramp. */
export function heat(t: number): [number, number, number] {
  const stops = [
    [30, 27, 75],
    [37, 99, 235],
    [34, 211, 238],
    [163, 230, 53],
    [251, 191, 36],
  ]
  const x = Math.min(0.999, Math.max(0, t)) * (stops.length - 1)
  const i = Math.floor(x)
  const f = x - i
  return [0, 1, 2].map((c) => stops[i][c] + (stops[i + 1][c] - stops[i][c]) * f) as [number, number, number]
}
