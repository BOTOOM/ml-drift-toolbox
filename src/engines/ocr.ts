import { ctcDecode, textRegions } from '../lib/ctc'
import type { Box } from '../lib/geometry'
import { context, IMAGENET, letterboxToTensor, makeCanvas, pixelsToTensor, type Frame } from '../lib/image'
import { fetchText, Net, nextFrame, once } from './runtime'

export interface TextLine {
  box: Box
  text: string
  confidence: number
}

export async function loadOcr() {
  const det = await once('ocr-det', () => Net.load('ocr', 'det'))
  const rec = await once('ocr-rec', () => Net.load('ocr', 'rec'))
  const chars = ['', ...(await fetchText('ocr', 'dict')).replace(/\r/g, '').replace(/\n$/, '').split('\n'), ' ']
  return async (frame: Frame, onProgress?: (done: number, total: number) => void): Promise<TextLine[]> => {
    const { data, ratio } = letterboxToTensor(frame, 640, 0, { layout: 'nchw', ...IMAGENET })
    const [prob] = await det.run([{ data, shape: [1, 3, 640, 640] }])
    const regions = textRegions(prob, 640, 640).slice(0, 80)
    const lines: TextLine[] = []
    for (const [index, r] of regions.entries()) {
      const box = { x: r.x / ratio, y: r.y / ratio, w: r.w / ratio, h: r.h / ratio }
      // Long lines are split so characters are not squashed into the fixed 320px input.
      const parts = Math.max(1, Math.ceil((box.w * 48) / box.h / 320))
      let text = ''
      let confidence = 0
      for (let p = 0; p < parts; p++) {
        const canvas = makeCanvas(320, 48)
        const ctx = context(canvas)
        ctx.fillStyle = 'rgb(127,127,127)'
        ctx.fillRect(0, 0, 320, 48)
        const sourceWidth = box.w / parts
        const width = Math.min(320, Math.ceil((sourceWidth * 48) / box.h))
        ctx.drawImage(frame, box.x + p * sourceWidth, box.y, sourceWidth, box.h, 0, 0, width, 48)
        const input = pixelsToTensor(ctx.getImageData(0, 0, 320, 48).data, 320, 48, {
          layout: 'nchw',
          bgr: true,
          mean: [127.5, 127.5, 127.5],
          std: [127.5, 127.5, 127.5],
        })
        const [logits] = await rec.run([{ data: input, shape: [1, 3, 48, 320] }])
        const decoded = ctcDecode(logits, 40, chars)
        text += decoded.text
        confidence += decoded.confidence / parts
      }
      if (text.trim()) lines.push({ box, text, confidence })
      onProgress?.(index + 1, regions.length)
      await nextFrame()
    }
    return lines
  }
}
