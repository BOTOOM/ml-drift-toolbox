const START = 49406
const END = 49407
const LENGTH = 77

function byteAlphabet(): string[] {
  const printable = new Set<number>()
  for (const [from, to] of [[33, 126], [161, 172], [174, 255]]) for (let b = from; b <= to; b++) printable.add(b)
  let extra = 0
  return Array.from({ length: 256 }, (_, b) => String.fromCharCode(printable.has(b) ? b : 256 + extra++))
}

export class ClipTokenizer {
  private vocab: Record<string, number>
  private ranks = new Map<string, number>()
  private bytes = byteAlphabet()

  constructor(vocab: Record<string, number>, merges: string) {
    this.vocab = vocab
    merges
      .split('\n')
      .slice(1)
      .forEach((line) => {
        const pair = line.trim()
        if (pair) this.ranks.set(pair, this.ranks.size)
      })
  }

  private bpe(word: string): string[] {
    let parts = Array.from(word)
    parts[parts.length - 1] += '</w>'
    while (parts.length > 1) {
      let best = -1
      let rank = Infinity
      for (let i = 0; i < parts.length - 1; i++) {
        const r = this.ranks.get(`${parts[i]} ${parts[i + 1]}`)
        if (r !== undefined && r < rank) {
          rank = r
          best = i
        }
      }
      if (best < 0) break
      const a = parts[best]
      const b = parts[best + 1]
      const merged: string[] = []
      for (let i = 0; i < parts.length; i++) {
        if (i < parts.length - 1 && parts[i] === a && parts[i + 1] === b) {
          merged.push(a + b)
          i++
        } else merged.push(parts[i])
      }
      parts = merged
    }
    return parts
  }

  encode(text: string): { ids: number[]; eot: number } {
    const words = text.toLowerCase().match(/'s|'t|'re|'ve|'m|'ll|'d|\p{L}+|\p{N}|[^\s\p{L}\p{N}]+/gu) ?? []
    const tokens: number[] = []
    for (const word of words) {
      const mapped = Array.from(new TextEncoder().encode(word), (b) => this.bytes[b]).join('')
      for (const piece of this.bpe(mapped)) {
        const id = this.vocab[piece]
        if (id !== undefined) tokens.push(id)
      }
    }
    const used = tokens.slice(0, LENGTH - 2)
    const ids = new Array<number>(LENGTH).fill(END)
    ids[0] = START
    used.forEach((t, i) => (ids[i + 1] = t))
    return { ids, eot: used.length + 1 }
  }
}

export function float16ToFloat32(bytes: Uint8Array): Float32Array {
  const half = new Uint16Array(bytes.slice().buffer)
  const out = new Float32Array(half.length)
  for (let i = 0; i < half.length; i++) {
    const h = half[i]
    const sign = h & 0x8000 ? -1 : 1
    const exp = (h >> 10) & 31
    const frac = h & 1023
    out[i] = exp === 0 ? sign * frac * 2 ** -24 : exp === 31 ? (frac ? NaN : sign * Infinity) : sign * (1024 + frac) * 2 ** (exp - 25)
  }
  return out
}
