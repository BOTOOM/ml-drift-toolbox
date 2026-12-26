export const SAMPLE_RATE = 16000

interface Filter {
  start: number
  weights: Float64Array
}

function triangles(bins: number, fftBins: number, scale: (hz: number) => number, unscale: (m: number) => number,
  low: number, high: number, fftSize: number, slaneyNorm: boolean): Filter[] {
  const lo = scale(low)
  const step = (scale(high) - lo) / (bins + 1)
  return Array.from({ length: bins }, (_, b) => {
    const [left, center, right] = [lo + b * step, lo + (b + 1) * step, lo + (b + 2) * step]
    const weights = new Float64Array(fftBins)
    for (let k = 0; k < fftBins; k++) {
      const hz = (k * SAMPLE_RATE) / fftSize
      // Slaney triangles are linear in Hz, Kaldi's are linear in mel.
      const [x, l, c, r] = slaneyNorm ? [hz, unscale(left), unscale(center), unscale(right)] : [scale(hz), left, center, right]
      const w = Math.max(0, Math.min((x - l) / (c - l), (r - x) / (r - c)))
      weights[k] = slaneyNorm ? (w * 2) / (r - l) : w
    }
    const start = Math.max(0, weights.findIndex((w) => w > 0))
    let end = weights.length
    while (end > start && weights[end - 1] === 0) end--
    return { start, weights: weights.slice(start, end) }
  })
}

const slaneyMel = (hz: number) => (hz < 1000 ? (hz * 3) / 200 : 15 + Math.log(hz / 1000) / (Math.log(6.4) / 27))
const slaneyHz = (m: number) => (m < 15 ? (m * 200) / 3 : 1000 * Math.exp((m - 15) * (Math.log(6.4) / 27)))
const kaldiMel = (hz: number) => 1127 * Math.log(1 + hz / 700)
const kaldiHz = (m: number) => 700 * (Math.exp(m / 1127) - 1)

function dftPower(size: number) {
  const bins = size / 2 + 1
  const cos = new Float64Array(size)
  const sin = new Float64Array(size)
  for (let i = 0; i < size; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / size)
    sin[i] = Math.sin((2 * Math.PI * i) / size)
  }
  return (frame: Float64Array, out: Float64Array) => {
    for (let k = 0; k < bins; k++) {
      let re = 0
      let im = 0
      for (let n = 0, p = 0; n < frame.length; n++) {
        re += frame[n] * cos[p]
        im -= frame[n] * sin[p]
        p += k
        if (p >= size) p -= size
      }
      out[k] = re * re + im * im
    }
  }
}

function applyFilters(filters: Filter[], power: Float64Array, emit: (bin: number, energy: number) => void) {
  filters.forEach((f, b) => {
    let e = 0
    for (let i = 0; i < f.weights.length; i++) e += f.weights[i] * power[f.start + i]
    emit(b, e)
  })
}

/** Whisper front-end: 30 s of audio to a planar [80, 3000] log-mel spectrogram. */
export function whisperMel(audio: Float32Array): Float32Array {
  const samples = SAMPLE_RATE * 30
  const padded = new Float64Array(samples + 400)
  padded.set(audio.subarray(0, samples), 200)
  for (let i = 0; i < 200; i++) {
    padded[i] = padded[400 - i]
    padded[samples + 200 + i] = padded[samples + 198 - i]
  }
  const window = Float64Array.from({ length: 400 }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / 400))
  const filters = triangles(80, 201, slaneyMel, slaneyHz, 0, 8000, 400, true)
  const dft = dftPower(400)
  const frame = new Float64Array(400)
  const power = new Float64Array(201)
  const out = new Float32Array(80 * 3000)
  let max = -Infinity
  for (let t = 0; t < 3000; t++) {
    let silent = true
    for (let i = 0; i < 400; i++) {
      frame[i] = padded[t * 160 + i] * window[i]
      if (frame[i] !== 0) silent = false
    }
    if (silent) power.fill(0)
    else dft(frame, power)
    applyFilters(filters, power, (b, e) => {
      const v = Math.log10(Math.max(e, 1e-10))
      out[b * 3000 + t] = v
      if (v > max) max = v
    })
  }
  for (let i = 0; i < out.length; i++) out[i] = (Math.max(out[i], max - 8) + 4) / 4
  return out
}

/** Kaldi-style 80-bin fbank over exactly `frames` 25 ms windows, mean-normalised per bin. */
export function kaldiFbank(audio: Float32Array, frames = 500): Float32Array {
  const needed = (frames - 1) * 160 + 400
  const samples = new Float64Array(needed)
  for (let i = 0; i < needed; i++) samples[i] = (audio[i % audio.length] ?? 0) * 32768
  const window = Float64Array.from({ length: 400 }, (_, i) => 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / 399))
  const filters = triangles(80, 257, kaldiMel, kaldiHz, 20, 8000, 512, false)
  const dft = dftPower(512)
  const frame = new Float64Array(400)
  const power = new Float64Array(257)
  const out = new Float32Array(frames * 80)
  for (let t = 0; t < frames; t++) {
    let mean = 0
    for (let i = 0; i < 400; i++) mean += samples[t * 160 + i]
    mean /= 400
    for (let i = 0; i < 400; i++) frame[i] = samples[t * 160 + i] - mean
    for (let i = 399; i > 0; i--) frame[i] -= 0.97 * frame[i - 1]
    frame[0] -= 0.97 * frame[0]
    for (let i = 0; i < 400; i++) frame[i] *= window[i]
    dft(frame, power)
    applyFilters(filters, power, (b, e) => (out[t * 80 + b] = Math.log(Math.max(e, 1.19e-7))))
  }
  for (let b = 0; b < 80; b++) {
    let mean = 0
    for (let t = 0; t < frames; t++) mean += out[t * 80 + b]
    mean /= frames
    for (let t = 0; t < frames; t++) out[t * 80 + b] -= mean
  }
  return out
}
