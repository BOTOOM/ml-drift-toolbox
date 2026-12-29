import { findRegions } from './regions'

export function greenPatches(data: Uint8ClampedArray, width: number, height: number) {
  const mask = new Uint8Array(width * height)
  let green = 0
  for (let i = 0; i < mask.length; i++) {
    const offset = 4 * i
    const g = data[offset + 1]
    if (data[offset + 3] && g >= 50 && g - data[offset] > 15 && g - data[offset + 2] > 20) {
      mask[i] = 1
      green++
    }
  }
  const regions = findRegions(mask, width, height, 1, Math.max(10, mask.length * 0.001))
  return { regions, fraction: green / mask.length }
}

/** Mark near-black pixels in blue and near-white pixels in red, leaving midtones intact. */
export function markExposure(data: Uint8ClampedArray) {
  let shadows = 0
  let highlights = 0
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue
    if (Math.max(data[i], data[i + 1], data[i + 2]) <= 5) {
      shadows++
      data.set([30, 110, 255], i)
    } else if (Math.min(data[i], data[i + 1], data[i + 2]) >= 250) {
      highlights++
      data.set([255, 45, 70], i)
    }
  }
  return { shadows, highlights }
}

/** Average original RGB values within the five most populated bins (2 bits per channel). */
export function dominantColors(data: Uint8ClampedArray) {
  const bins = Array.from({ length: 64 }, () => ({ sum: [0, 0, 0], count: 0 }))
  let pixels = 0
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue
    const bin = bins[(data[i] >> 6) * 16 + (data[i + 1] >> 6) * 4 + (data[i + 2] >> 6)]
    bin.count++
    pixels++
    for (let c = 0; c < 3; c++) bin.sum[c] += data[i + c]
  }
  return bins.filter((bin) => bin.count).sort((a, b) => b.count - a.count).slice(0, 5).map(({ sum, count }) => ({
    hex: '#' + sum.map((value) => Math.round(value / count).toString(16).padStart(2, '0')).join(''),
    fraction: count / pixels,
  }))
}

export function portraitMargins(classes: Uint8Array, width: number) {
  const third = Math.floor(width / 3)
  let left = 0
  let right = 0
  classes.forEach((person, i) => {
    if (!person) return
    if (i % width < third) left++
    if (i % width >= width - third) right++
  })
  const area = third * (classes.length / width)
  return { left: left / area, right: right / area }
}
