import { ClipTokenizer, float16ToFloat32 } from '../lib/clipTokenizer'
import { full, IMAGENET, resizeToTensor, type Frame } from '../lib/image'
import { fetchBytes, fetchText, Net, once } from './runtime'

export const CLIPSEG_SIZE = 352
export const PROMPT_REQUIRED = 'Escribe una descripción en inglés o elige una opción.'
const DIM = 512

/** Text-prompted segmentation: returns a 352×352 probability map for one English prompt. */
export async function loadClipSeg() {
  const vision = await once('clipseg-vision', () => Net.load('clipseg', 'vision'))
  const text = await once('clipseg-text', () => Net.load('clipseg', 'text'))
  const decoder = await once('clipseg-decoder', () => Net.load('clipseg', 'decoder'))
  const assets = await once('clipseg-assets', async () => ({
    tokenizer: new ClipTokenizer(JSON.parse(await fetchText('clipseg', 'vocab')), await fetchText('clipseg', 'merges')),
    embeddings: float16ToFloat32(await fetchBytes('clipseg', 'embeddings')),
    projection: float16ToFloat32(await fetchBytes('clipseg', 'projection')),
  }))
  const conditions = new Map<string, Float32Array>()

  async function condition(prompt: string): Promise<Float32Array> {
    const cached = conditions.get(prompt)
    if (cached) return cached
    const { ids, eot } = assets.tokenizer.encode(prompt)
    const tokens = new Float32Array(ids.length * DIM)
    ids.forEach((id, i) => tokens.set(assets.embeddings.subarray(id * DIM, (id + 1) * DIM), i * DIM))
    const [hidden] = await text.run([{ data: tokens, shape: [1, 77, DIM] }])
    const cond = new Float32Array(DIM)
    for (let i = 0; i < DIM; i++) {
      const h = hidden[eot * DIM + i]
      for (let c = 0; c < DIM; c++) cond[c] += h * assets.projection[i * DIM + c]
    }
    conditions.set(prompt, cond)
    return cond
  }

  return async (frame: Frame, prompt: string): Promise<Float32Array> => {
    const textPrompt = prompt.trim()
    if (!textPrompt) throw new Error(PROMPT_REQUIRED)
    const data = resizeToTensor(frame, full(frame), CLIPSEG_SIZE, CLIPSEG_SIZE, { layout: 'nchw', ...IMAGENET })
    const features = await vision.run([{ data, shape: [1, 3, CLIPSEG_SIZE, CLIPSEG_SIZE] }])
    const cond = await condition(textPrompt)
    const [logits] = await decoder.run([
      ...features.map((f) => ({ data: f, shape: [1, 485, 768] })),
      { data: cond, shape: [1, DIM] },
    ])
    return logits.map((v) => 1 / (1 + Math.exp(-v)))
  }
}
