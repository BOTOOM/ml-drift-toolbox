import { kaldiFbank, SAMPLE_RATE, whisperMel } from '../lib/dsp'
import { topK } from '../lib/image'
import { isNoiseTag, labelSpeakers, makeWhisperDetokenizer, normalize, segmentsFromProbabilities, type Segment } from '../lib/speech'
import { fetchText, Net, nextFrame, once } from './runtime'

export async function decodeAudio(data: ArrayBuffer): Promise<Float32Array> {
  if (data.byteLength === 0) throw new Error('El archivo de audio está vacío.')
  const ctx = new AudioContext({ sampleRate: SAMPLE_RATE })
  try {
    const buffer = await ctx.decodeAudioData(data)
    const mono = new Float32Array(buffer.length)
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const channel = buffer.getChannelData(c)
      for (let i = 0; i < mono.length; i++) mono[i] += channel[i] / buffer.numberOfChannels
    }
    return mono
  } catch (e) {
    throw new Error(`No se pudo decodificar el audio (${e instanceof Error ? e.message : String(e)}). Prueba con otro formato (MP3, WAV, M4A o WebM).`)
  } finally {
    await ctx.close()
  }
}

export type WhisperSize = 'whisperTiny' | 'whisperBase'

export const WHISPER_LANGUAGES = { auto: 0, es: 50262, en: 50259, pt: 50267, fr: 50265, de: 50261, it: 50274 }
export type WhisperLanguage = keyof typeof WHISPER_LANGUAGES

const SOT = 50258
const TRANSCRIBE = 50359
const EOT = 50257
const NO_TIMESTAMPS = 50363
const LENGTH = 128
const VOCAB = 51865

export async function loadWhisper(size: WhisperSize = 'whisperTiny') {
  const net = await once(size, () => Net.load(size))
  const detokenize = await once('whisper-vocab', async () => makeWhisperDetokenizer(JSON.parse(await fetchText('whisperVocab', 'vocab'))))
  const mask = new Float32Array(LENGTH * LENGTH)
  for (let i = 0; i < LENGTH; i++) for (let j = i + 1; j < LENGTH; j++) mask[i * LENGTH + j] = -1e9

  async function logitsAt(encoded: Float32Array, tokens: number[]) {
    const input = new Int32Array(LENGTH).fill(EOT)
    input.set(tokens)
    const [logits] = await net.run(
      [
        { data: encoded, shape: [1, 1500, encoded.length / 1500] },
        { data: input, shape: [1, LENGTH] },
        { data: mask, shape: [1, 1, LENGTH, LENGTH] },
      ],
      'decode',
    )
    return logits.subarray((tokens.length - 1) * VOCAB, tokens.length * VOCAB)
  }

  const argmax = (values: Float32Array, from: number, to: number) => {
    let best = from
    for (let i = from + 1; i < to; i++) if (values[i] > values[best]) best = i
    return best
  }

  /** Transcribes up to 30 s of 16 kHz mono audio. */
  return async (audio: Float32Array, language: WhisperLanguage = 'auto'): Promise<string> => {
    const [encoded] = await net.run([{ data: whisperMel(audio), shape: [1, 80, 3000] }], 'encode')
    const lang = WHISPER_LANGUAGES[language] || argmax(await logitsAt(encoded, [SOT]), 50259, 50358)
    const tokens = [SOT, lang, TRANSCRIBE, NO_TIMESTAMPS]
    const output: number[] = []
    while (tokens.length < LENGTH) {
      const next = argmax(await logitsAt(encoded, tokens), 0, EOT + 1)
      if (next === EOT) break
      tokens.push(next)
      output.push(next)
      const n = output.length
      // Greedy decoding can loop on noise; stop on a phrase repeated three times.
      if ([1, 2, 3, 4, 5, 6].some((p) => n >= 3 * p && output.slice(n - p * 3, n - p).every((t, i) => t === output[n - p * 3 + p + i]))) break
      await nextFrame()
    }
    return detokenize(output)
  }
}

export async function loadVad() {
  const net = await once('vad', () => Net.load('vad'))
  return async (audio: Float32Array): Promise<Segment[]> => {
    let state = new Float32Array(2 * 128)
    const probs: number[] = []
    for (let start = 0; start + 512 <= audio.length; start += 512) {
      const input = new Float32Array(576)
      if (start >= 64) input.set(audio.subarray(start - 64, start + 512))
      else input.set(audio.subarray(0, 512), 64)
      const outputs = await net.run([
        { data: input, shape: [1, 576] },
        { data: state, shape: [2, 1, 128] },
      ])
      probs.push(outputs.find((o) => o.length === 1)![0])
      state = outputs.find((o) => o.length > 1)! as Float32Array<ArrayBuffer>
      if (probs.length % 200 === 0) await nextFrame()
    }
    return segmentsFromProbabilities(probs, 512 / SAMPLE_RATE)
  }
}

export interface Utterance extends Segment {
  speaker: number
  text: string
}

export async function loadTranscriber(size: WhisperSize, diarize: boolean) {
  const vad = await loadVad()
  const whisper = await loadWhisper(size)
  const embedder = diarize ? await once('speaker', () => Net.load('speaker')) : null
  return async (
    audio: Float32Array,
    language: WhisperLanguage,
    speakers: number,
    onUpdate: (utterances: Utterance[], done: number, total: number) => void,
    onStage?: (stage: string) => void,
  ): Promise<Utterance[]> => {
    onStage?.('Detectando voz…')
    const segments = await vad(audio)
    const slice = (s: Segment) => audio.subarray(Math.floor(s.start * SAMPLE_RATE), Math.floor(s.end * SAMPLE_RATE))
    let labels = segments.map(() => 0)
    if (embedder && segments.length > 1) {
      onStage?.(`Identificando hablantes (0/${segments.length})…`)
      const embeddings: Float32Array[] = []
      for (const [i, segment] of segments.entries()) {
        const [vector] = await embedder.run([{ data: kaldiFbank(slice(segment)), shape: [1, 500, 80] }])
        embeddings.push(normalize(vector))
        onStage?.(`Identificando hablantes (${i + 1}/${segments.length})…`)
        await nextFrame()
      }
      labels = labelSpeakers(embeddings, segments.map((s) => s.end - s.start), speakers)
    }
    const utterances: Utterance[] = []
    for (const [i, segment] of segments.entries()) {
      onStage?.(`Transcribiendo fragmento ${i + 1} de ${segments.length}…`)
      const text = await whisper(slice(segment), language)
      if (text && !isNoiseTag(text)) utterances.push({ ...segment, speaker: labels[i], text })
      onUpdate([...utterances], i + 1, segments.length)
      await nextFrame()
    }
    return utterances
  }
}

export interface SoundEvent {
  time: number
  labels: { label: string; score: number }[]
}

export async function loadSoundClassifier() {
  const net = await once('yamnet', () => Net.load('yamnet'))
  const labels = (await fetchText('yamnet', 'labels')).trim().split('\n').map((l) => l.trim())
  return async (audio: Float32Array): Promise<SoundEvent[]> => {
    const events: SoundEvent[] = []
    for (let start = 0; start === 0 || start + 7800 < audio.length; start += 7800) {
      const window = new Float32Array(15600)
      window.set(audio.subarray(start, start + 15600))
      const [scores] = await net.run([{ data: window, shape: [15600] }])
      events.push({
        time: start / SAMPLE_RATE,
        labels: topK(scores, 3).map((t) => ({ label: labels[t.index], score: t.score })),
      })
      if (events.length % 40 === 0) await nextFrame()
    }
    return events
  }
}
