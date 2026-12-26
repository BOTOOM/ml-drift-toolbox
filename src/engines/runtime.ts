import { loadAndCompile, loadLiteRt, Tensor, type CompiledModel } from '@litertjs/core'
import { MODELS, type ModelId } from './models'

export type Accelerator = 'auto' | 'webgpu' | 'wasm'

export interface Progress {
  label: string
  loaded: number
  total: number
}

type Listener = () => void

export const telemetry = {
  progress: null as Progress | null,
  latencyMs: 0,
  lastModel: '',
  backend: '' as '' | 'webgpu' | 'wasm',
  accelerator: 'auto' as Accelerator,
  webGpu: null as boolean | null,
  version: 0,
}

const listeners = new Set<Listener>()

export function subscribe(listener: Listener) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export function publish(patch: Partial<typeof telemetry>) {
  Object.assign(telemetry, patch, { version: telemetry.version + 1 })
  listeners.forEach((l) => l())
}

export const assetUrl = (path: string) => new URL(import.meta.env.BASE_URL + path, location.href).href

export const hasWebGpu = () => telemetry.webGpu ?? (typeof navigator !== 'undefined' && 'gpu' in navigator)

let gpuProbe: Promise<boolean> | null = null
export function probeWebGpu(): Promise<boolean> {
  gpuProbe ??= (async () => {
    if (typeof navigator === 'undefined' || !('gpu' in navigator) || !navigator.gpu) return false
    try {
      const adapter = await navigator.gpu.requestAdapter()
      return adapter !== null
    } catch {
      return false
    }
  })().then((ok) => {
    publish({ webGpu: ok })
    return ok
  })
  return gpuProbe
}

if (typeof navigator !== 'undefined') void probeWebGpu()

let runtime: Promise<unknown> | null = null
function ensureRuntime() {
  runtime ??= loadLiteRt(assetUrl('wasm/')).catch((e) => {
    runtime = null
    throw e
  })
  return runtime
}

const CACHE = 'ml-drift-models-v1'

/** Downloads a model asset once, keeps it in the Cache API and reports progress. */
export async function fetchAsset(url: string, label: string): Promise<Uint8Array> {
  const cache = 'caches' in globalThis ? await caches.open(CACHE).catch(() => null) : null
  const hit = await cache?.match(url)
  if (hit) return new Uint8Array(await hit.arrayBuffer())

  let response: Response | undefined
  try {
    response = await fetch(url)
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`)
    const total = Number(response.headers.get('content-length')) || 0
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let loaded = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
      loaded += value.length
      publish({ progress: { label, loaded, total } })
    }
    const bytes = new Uint8Array(loaded)
    let offset = 0
    for (const chunk of chunks) {
      bytes.set(chunk, offset)
      offset += chunk.length
    }
    await cache?.put(url, new Response(bytes)).catch(() => {})
    return bytes
  } catch (cause) {
    const status = response && !response.ok ? ` (HTTP ${response.status})` : ''
    throw new Error(`No se pudo completar la descarga del modelo ${label}${status}. Comprueba la conexión y vuelve a intentarlo.`, { cause })
  } finally {
    publish({ progress: null })
  }
}

export const fetchText = async (id: ModelId, key: string) => {
  const files = MODELS[id].files as Record<string, { url: string }>
  return new TextDecoder().decode(await fetchAsset(files[key].url, MODELS[id].name))
}

export const fetchBytes = async (id: ModelId, key: string) => {
  const files = MODELS[id].files as Record<string, { url: string }>
  return fetchAsset(files[key].url, MODELS[id].name)
}

export interface TensorData {
  data: Float32Array | Int32Array
  shape: number[]
}

export class Net {
  private model: CompiledModel
  readonly backend: 'webgpu' | 'wasm'
  private name: string

  private constructor(model: CompiledModel, backend: 'webgpu' | 'wasm', name: string) {
    this.model = model
    this.backend = backend
    this.name = name
  }

  static async load(id: ModelId, key = 'net'): Promise<Net> {
    const info = MODELS[id]
    await ensureRuntime()
    const bytes = await fetchBytes(id, key)
    const wanted = telemetry.accelerator
    const useGpu = !info.wasmOnly && key !== 'decoder' && wanted !== 'wasm' && (await probeWebGpu())
    if (useGpu) {
      try {
        return new Net(await loadAndCompile(bytes, { accelerator: 'webgpu' }), 'webgpu', info.name)
      } catch (e) {
        console.warn(`${info.name}: WebGPU no disponible, se usa WASM`, e)
      }
    }
    return new Net(await loadAndCompile(bytes, { accelerator: 'wasm' }), 'wasm', info.name)
  }

  /** Runs one signature and returns CPU copies of every output, in declaration order. */
  async run(inputs: TensorData[], signature?: string): Promise<Float32Array[]> {
    const started = performance.now()
    const signatures = this.model.signatures
    const sig = signature ? signatures[signature] : Object.values(signatures)[0]
    const tensors = inputs.map((i) => new Tensor(i.data, i.shape))
    try {
      const results: Float32Array[] = []
      for (const out of await sig.run(tensors)) {
        results.push((await out.data()).slice() as Float32Array)
        out.delete()
      }
      publish({ latencyMs: performance.now() - started, lastModel: this.name, backend: this.backend })
      return results
    } finally {
      tensors.forEach((t) => t.delete())
    }
  }

  delete() {
    this.model.delete()
  }
}

const loaded = new Map<string, Promise<unknown>>()

/** Memoises an expensive engine; switching accelerator builds a fresh one. */
export function once<T>(key: string, create: () => Promise<T>): Promise<T> {
  const cacheKey = `${telemetry.accelerator}:${key}`
  let value = loaded.get(cacheKey) as Promise<T> | undefined
  if (!value) {
    value = create().catch((e) => {
      loaded.delete(cacheKey)
      throw e
    })
    loaded.set(cacheKey, value)
  }
  return value
}

/** Lets the browser paint between heavy synchronous inference steps. */
export const nextFrame = () => new Promise<void>((r) => setTimeout(r, 0))
