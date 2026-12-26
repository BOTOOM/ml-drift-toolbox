export interface Segment {
  start: number
  end: number
}

/** Turns per-chunk voice probabilities into speech segments (seconds). */
export function segmentsFromProbabilities(
  probs: ArrayLike<number>,
  chunkSeconds: number,
  { threshold = 0.5, minSpeech = 0.3, minSilence = 0.4, pad = 0.1, maxLength = 15 } = {},
): Segment[] {
  const duration = probs.length * chunkSeconds
  const raw: Segment[] = []
  let start = -1
  let silence = 0
  for (let i = 0; i <= probs.length; i++) {
    const t = i * chunkSeconds
    const voiced = i < probs.length && probs[i] >= (start < 0 ? threshold : threshold - 0.15)
    if (voiced) {
      if (start < 0) start = t
      silence = 0
      if (t + chunkSeconds - start >= maxLength) {
        raw.push({ start, end: t + chunkSeconds })
        start = -1
      }
    } else if (start >= 0) {
      silence += chunkSeconds
      if (silence >= minSilence || i === probs.length) {
        raw.push({ start, end: t + chunkSeconds - silence })
        start = -1
        silence = 0
      }
    }
  }
  return raw
    .filter((s) => s.end - s.start >= minSpeech)
    .map((s) => ({ start: Math.max(0, s.start - pad), end: Math.min(duration, s.end + pad) }))
}

export function normalize(v: Float32Array): Float32Array {
  let norm = 0
  for (const x of v) norm += x * x
  norm = Math.sqrt(norm) || 1
  return v.map((x) => x / norm)
}

/**
 * Average-linkage clustering on cosine distance of unit vectors. Returns a speaker index per
 * embedding, numbered by first appearance. `count` forces the number of speakers.
 */
export function clusterSpeakers(embeddings: Float32Array[], threshold = 0.7046, count = 0): number[] {
  let clusters = embeddings.map((_, i) => [i])
  const dist = embeddings.map((a) => embeddings.map((b) => 1 - a.reduce((s, x, i) => s + x * b[i], 0)))
  while (clusters.length > Math.max(1, count)) {
    let best = [0, 1]
    let bestDistance = Infinity
    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        let sum = 0
        for (const a of clusters[i]) for (const b of clusters[j]) sum += dist[a][b]
        const d = sum / (clusters[i].length * clusters[j].length)
        if (d < bestDistance) {
          bestDistance = d
          best = [i, j]
        }
      }
    }
    if (!count && bestDistance > threshold) break
    clusters[best[0]] = clusters[best[0]].concat(clusters[best[1]])
    clusters = clusters.filter((_, i) => i !== best[1])
  }
  const labels = new Array<number>(embeddings.length)
  clusters.sort((a, b) => Math.min(...a) - Math.min(...b)).forEach((c, speaker) => c.forEach((i) => (labels[i] = speaker)))
  return labels
}

/**
 * Speaker index per segment. Clips shorter than `minSeconds` give unreliable voice embeddings, so
 * they don't create speakers: each one joins the closest speaker found among the longer clips.
 */
export function labelSpeakers(embeddings: Float32Array[], seconds: number[], count = 0, minSeconds = 2): number[] {
  const long = embeddings.map((_, i) => i).filter((i) => seconds[i] >= minSeconds)
  if (long.length < Math.max(2, count)) return clusterSpeakers(embeddings, undefined, count)
  const clusters = clusterSpeakers(long.map((i) => embeddings[i]), undefined, count)
  const similarity = (a: Float32Array, b: Float32Array) => a.reduce((s, x, i) => s + x * b[i], 0)
  const labels = embeddings.map((embedding, i) => {
    const own = long.indexOf(i)
    if (own >= 0) return clusters[own]
    const scores = long.map((j) => similarity(embedding, embeddings[j]))
    return clusters[scores.indexOf(Math.max(...scores))]
  })
  const order = [...new Set(labels)]
  return labels.map((label) => order.indexOf(label))
}

/** Whisper writes noises as a tag such as "[Cough]" or "(music)". */
export const isNoiseTag = (text: string) => /^\s*[[(*][^\])*]*[\])*]\s*$/.test(text)

/** Inverse of the byte-to-unicode alphabet used by Whisper's BPE vocabulary. */
export function makeWhisperDetokenizer(vocab: Record<string, number>) {
  const printable = new Set<number>()
  for (const [from, to] of [[33, 126], [161, 172], [174, 255]]) for (let b = from; b <= to; b++) printable.add(b)
  const decode = new Map<string, number>()
  let extra = 0
  for (let b = 0; b < 256; b++) decode.set(String.fromCharCode(printable.has(b) ? b : 256 + extra++), b)
  const tokens: string[] = []
  for (const [token, id] of Object.entries(vocab)) tokens[id] = token
  return (ids: number[]) =>
    new TextDecoder().decode(Uint8Array.from(ids.flatMap((id) => Array.from(tokens[id] ?? '', (c) => decode.get(c) ?? 32)))).trim()
}
