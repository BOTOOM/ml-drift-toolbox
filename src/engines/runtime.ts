import { loadAndCompile, loadLiteRt, Tensor, type CompiledModel } from '@litertjs/core'
import { MODELS, type ModelId } from './models'

export type Accelerator = 'auto' | 'webgpu' | 'wasm'
type WebGpuAvailability = 'checking' | 'available' | 'not-supported' | 'no-adapter'
type WasmFallback = { model: string; reason: 'unavailable' | 'compile-failed' | 'wasm-only' }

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
  webGpu: 'checking' as WebGpuAvailability,
  fallback: null as WasmFallback | null,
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

let adapterProbe: Promise<WebGpuAvailability> | undefined
export function probeWebGpu() {
  adapterProbe ??= (async (): Promise<WebGpuAvailability> => {
    try {
      if (!globalThis.navigator?.gpu) return 'not-supported'
      return (await navigator.gpu.requestAdapter()) ? 'available' : 'no-adapter'
    } catch {
      return 'no-adapter'
    }
  })().then((webGpu) => {
    publish({ webGpu })
    return webGpu
  })
  return adapterProbe
}

let runtime: Promise<unknown> | null = null
function ensureRuntime() {
  runtime ??= loadLiteRt(assetUrl('wasm/')).catch((e) => {
    runtime = null
    throw e
  })
  return runtime
}

const CACHE = 'ml-drift-models-v1'

const modelAssets = new Map(
  Object.entries(MODELS).flatMap(([id, model]) => {
    const files = Object.values(model.files)
    return files.map(({ url, mb }) => [url, { id, label: model.name, mb, totalFiles: files.length }] as const)
  }),
)

export interface CachedAppModel {
  id: string
  label: string
  bytes?: number
  files: number
  totalFiles: number
}

async function existingModelCache() {
  if (globalThis.caches && await caches.has(CACHE)) return caches.open(CACHE)
}

export async function listCachedAppModels(): Promise<CachedAppModel[]> {
  const cache = await existingModelCache()
  if (!cache) return []
  const models = new Map<string, CachedAppModel>()
  for (const request of await cache.keys()) {
    const asset = modelAssets.get(request.url)
    const id = asset?.id ?? request.url
    const label = asset?.label ?? new URL(request.url).pathname.split('/').pop() ?? request.url
    const response = await cache.match(request)
    if (!response) continue
    const length = response.headers.get('content-length')
    const bytes = length !== null ? Number(length) : asset ? asset.mb * 1e6 : undefined
    const model = models.get(id)
    if (model) {
      model.files++
      if (model.bytes !== undefined && bytes !== undefined) model.bytes += bytes
      else model.bytes = undefined
    } else {
      models.set(id, { id, label, bytes, files: 1, totalFiles: asset?.totalFiles ?? 1 })
    }
  }
  return [...models.values()]
}

export async function deleteCachedAppModel(id: string): Promise<void> {
  const cache = await existingModelCache()
  if (!cache) return
  const requests = (await cache.keys()).filter(({ url }) => (modelAssets.get(url)?.id ?? url) === id)
  await Promise.all(requests.map((request) => cache.delete(request)))
}

export async function clearCachedAppModels(): Promise<void> {
  await globalThis.caches?.delete(CACHE)
}

/** Downloads a model asset once, keeps it in the Cache API and reports progress. */
export async function fetchAsset(url: string, label: string): Promise<Uint8Array> {
  const cache = 'caches' in globalThis ? await caches.open(CACHE).catch(() => null) : null
  const hit = await cache?.match(url)
  if (hit) return new Uint8Array(await hit.arrayBuffer())

  const downloadError = (cause: unknown) =>
    new Error(`No se pudo descargar ${label}. Comprueba tu conexión e inténtalo de nuevo.`, { cause })
  const response = await fetch(url).catch((cause) => { throw downloadError(cause) })
  if (!response.ok) throw new Error(`No se pudo descargar ${label} (HTTP ${response.status}). Inténtalo de nuevo.`)
  if (!response.body) throw downloadError(undefined)
  const total = Number(response.headers.get('content-length')) || 0
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let loaded = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
      loaded += value.length
      publish({ progress: { label, loaded, total } })
    }
  } catch (cause) {
    throw downloadError(cause)
  } finally {
    publish({ progress: null })
  }
  const bytes = new Uint8Array(loaded)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  await cache?.put(url, new Response(bytes, { headers: { 'content-length': String(bytes.byteLength) } })).catch(() => {})
  return bytes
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
  private fallback: WasmFallback | null

  private constructor(model: CompiledModel, backend: 'webgpu' | 'wasm', name: string, fallback: WasmFallback | null = null) {
    this.model = model
    this.backend = backend
    this.name = name
    this.fallback = fallback
  }

  static async load(id: ModelId, key = 'net'): Promise<Net> {
    const info = MODELS[id]
    const wanted = telemetry.accelerator
    await ensureRuntime()
    const bytes = await fetchBytes(id, key)
    let fallback: WasmFallback | null = null
    if (wanted !== 'wasm') {
      if (info.wasmOnly || key === 'decoder') {
        if (wanted === 'webgpu') fallback = { model: info.name, reason: 'wasm-only' }
      } else if (await probeWebGpu() === 'available') {
        try {
          return new Net(await loadAndCompile(bytes, { accelerator: 'webgpu' }), 'webgpu', info.name)
        } catch (e) {
          console.warn(`${info.name}: WebGPU no disponible, se usa WASM`, e)
          fallback = { model: info.name, reason: 'compile-failed' }
        }
      } else {
        fallback = { model: info.name, reason: 'unavailable' }
      }
    }
    const model = await loadAndCompile(bytes, { accelerator: 'wasm' })
    if (fallback) publish({ fallback })
    return new Net(model, 'wasm', info.name, fallback)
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
      publish({
        latencyMs: performance.now() - started,
        lastModel: this.name,
        backend: this.backend,
        ...(this.fallback ? { fallback: this.fallback } : {}),
      })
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
