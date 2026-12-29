import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LLMS, MODELS } from '../src/engines/models'

const { compile, load, sdkCache, createEngine, loadLiteRtLm } = vi.hoisted(() => ({
  compile: vi.fn(),
  load: vi.fn(),
  sdkCache: vi.fn(),
  createEngine: vi.fn(),
  loadLiteRtLm: vi.fn(),
}))

vi.mock('@litertjs/core', () => ({ loadAndCompile: compile, loadLiteRt: load, Tensor: class {} }))
vi.mock('@litert-lm/core', () => ({ Engine: { create: createEngine }, loadLiteRtLm }))
vi.mock('@litert-lm/core/model-cache', () => ({ getDefaultModelCache: sdkCache }))

afterEach(() => {
  vi.restoreAllMocks()
  vi.resetAllMocks()
  vi.resetModules()
  vi.unstubAllGlobals()
})

describe('WebGPU availability and fallback', () => {
  it('probes an exposed API only once, even when called concurrently', async () => {
    const requestAdapter = vi.fn().mockResolvedValue({})
    vi.stubGlobal('navigator', { gpu: { requestAdapter } })
    const { probeWebGpu, telemetry } = await import('../src/engines/runtime')
    expect(await Promise.all([probeWebGpu(), probeWebGpu()])).toEqual(['available', 'available'])
    expect(await probeWebGpu()).toBe('available')
    expect(telemetry.webGpu).toBe('available')
    expect(requestAdapter).toHaveBeenCalledTimes(1)
  })

  it('distinguishes an absent WebGPU API from an available one', async () => {
    vi.stubGlobal('navigator', {})
    const { probeWebGpu } = await import('../src/engines/runtime')
    expect(await probeWebGpu()).toBe('not-supported')
  })

  it.each(['unavailable', 'compile-failed'] as const)('reports WASM after WebGPU is %s', async (reason) => {
    const requestAdapter = vi.fn().mockResolvedValue(reason === 'unavailable' ? null : {})
    vi.stubGlobal('navigator', { gpu: { requestAdapter } })
    vi.stubGlobal('location', { href: 'http://localhost/' })
    vi.stubGlobal('fetch', vi.fn(async () => new Response('model')))
    load.mockResolvedValue({})
    if (reason === 'compile-failed') compile.mockRejectedValueOnce(new Error('WebGPU could not compile'))
    compile.mockResolvedValue({})
    vi.spyOn(console, 'warn').mockImplementation(() => {})

    const { Net, telemetry } = await import('../src/engines/runtime')
    expect((await Net.load('face')).backend).toBe('wasm')
    expect(compile.mock.calls.map(([, { accelerator }]) => accelerator)).toEqual(
      reason === 'unavailable' ? ['wasm'] : ['webgpu', 'wasm'],
    )
    expect(telemetry.fallback).toEqual({ model: MODELS.face.name, reason })
  })

  it('does not mark an explicit WASM selection as a fallback', async () => {
    vi.stubGlobal('location', { href: 'http://localhost/' })
    vi.stubGlobal('fetch', vi.fn(async () => new Response('model')))
    load.mockResolvedValue({})
    compile.mockResolvedValue({})
    const { Net, publish, telemetry } = await import('../src/engines/runtime')
    publish({ accelerator: 'wasm' })
    expect((await Net.load('face')).backend).toBe('wasm')
    expect(telemetry.fallback).toBeNull()
  })

  it('handles a rejected adapter probe without rejecting callers', async () => {
    vi.stubGlobal('navigator', { gpu: { requestAdapter: vi.fn().mockRejectedValue(new Error('GPU denied')) } })
    const { probeWebGpu } = await import('../src/engines/runtime')
    expect(await probeWebGpu()).toBe('no-adapter')
  })
})

describe('vision and audio model cache', () => {
  it('groups cached files into models, deletes a group, and clears the app cache', async () => {
    const files = new Map([
      [MODELS.plant.files.net.url, new Response(null, { headers: { 'content-length': '250' } })],
      [MODELS.plant.files.species.url, new Response(null, { headers: { 'content-length': '25' } })],
      [MODELS.face.files.net.url, new Response(null, { headers: { 'content-length': '100' } })],
    ])
    const storage = {
      has: vi.fn(async () => true),
      open: vi.fn(async () => ({
        keys: async () => Array.from(files.keys(), (url) => new Request(url)),
        match: async (request: Request) => files.get(request.url),
        delete: async (request: Request) => files.delete(request.url),
      })),
      delete: vi.fn(async () => true),
    }
    vi.stubGlobal('caches', storage)
    const { listCachedAppModels, deleteCachedAppModel, clearCachedAppModels } = await import('../src/engines/runtime')
    expect(await listCachedAppModels()).toEqual([
      { id: 'plant', label: MODELS.plant.name, bytes: 275, files: 2, totalFiles: 2 },
      { id: 'face', label: MODELS.face.name, bytes: 100, files: 1, totalFiles: 1 },
    ])
    await deleteCachedAppModel('plant')
    expect([...files.keys()]).toEqual([MODELS.face.files.net.url])
    await clearCachedAppModels()
    expect(storage.delete).toHaveBeenCalledWith('ml-drift-models-v1')
  })

  it('does not create a cache merely to list an empty store', async () => {
    const open = vi.fn()
    vi.stubGlobal('caches', { has: vi.fn(async () => false), open })
    const { listCachedAppModels } = await import('../src/engines/runtime')
    expect(await listCachedAppModels()).toEqual([])
    expect(open).not.toHaveBeenCalled()
  })

  it('propagates storage errors rather than reporting an empty list', async () => {
    vi.stubGlobal('caches', { has: vi.fn().mockRejectedValue(new Error('Storage unavailable')) })
    const { listCachedAppModels } = await import('../src/engines/runtime')
    await expect(listCachedAppModels()).rejects.toThrow('Storage unavailable')
  })
})

describe('chat model cache', () => {
  it('lists SDK models with labels and delegates removal using the stored key', async () => {
    const [model] = LLMS
    const list = vi.fn().mockResolvedValue([{ key: 'cache-key', url: model.url, size: 614e6 }])
    const remove = vi.fn().mockResolvedValue(true)
    const clear = vi.fn().mockResolvedValue(undefined)
    sdkCache.mockReturnValue({ list, delete: remove, clear })
    const { listCachedChatModels, deleteCachedChatModel, clearCachedChatModels } = await import('../src/engines/llm')
    expect(await listCachedChatModels()).toEqual([{ id: 'cache-key', label: model.label, bytes: 614e6 }])
    await deleteCachedChatModel('cache-key')
    expect(remove).toHaveBeenCalledWith('cache-key')
    await clearCachedChatModels()
    expect(clear).toHaveBeenCalledOnce()
  })

  it('handles browsers where the SDK does not cache models', async () => {
    const { listCachedChatModels, deleteCachedChatModel, clearCachedChatModels } = await import('../src/engines/llm')
    expect(await listCachedChatModels()).toEqual([])
    await expect(deleteCachedChatModel('not-present')).resolves.toBeUndefined()
    await expect(clearCachedChatModels()).resolves.toBeUndefined()
  })

  it('propagates SDK failures to the manager', async () => {
    sdkCache.mockReturnValue({ list: vi.fn().mockRejectedValue(new Error('SDK cache unavailable')) })
    const { listCachedChatModels } = await import('../src/engines/llm')
    await expect(listCachedChatModels()).rejects.toThrow('SDK cache unavailable')
  })
})

describe('model download failures', () => {
  it('reports a Spanish connection error and can retry the same asset', async () => {
    const fetchModel = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(new Response('model'))
    vi.stubGlobal('fetch', fetchModel)
    const { fetchAsset, telemetry } = await import('../src/engines/runtime')
    await expect(fetchAsset(MODELS.face.files.net.url, MODELS.face.name))
      .rejects.toThrow('No se pudo descargar YuNet. Comprueba tu conexión e inténtalo de nuevo.')
    expect(await fetchAsset(MODELS.face.files.net.url, MODELS.face.name)).toEqual(new TextEncoder().encode('model'))
    expect(telemetry.progress).toBeNull()
  })

  it('keeps the HTTP status when the server rejects the download', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 503 })))
    const { fetchAsset } = await import('../src/engines/runtime')
    await expect(fetchAsset(MODELS.face.files.net.url, MODELS.face.name))
      .rejects.toThrow('No se pudo descargar YuNet (HTTP 503). Inténtalo de nuevo.')
  })

  it('clears progress if the stream is interrupted after starting', async () => {
    let chunks = 0
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (chunks++) controller.error(new Error('Connection lost'))
        else controller.enqueue(new Uint8Array([1]))
      },
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(stream)))
    const { fetchAsset, telemetry } = await import('../src/engines/runtime')
    await expect(fetchAsset(MODELS.face.files.net.url, MODELS.face.name))
      .rejects.toThrow('Comprueba tu conexión e inténtalo de nuevo.')
    expect(telemetry.progress).toBeNull()
  })
})

describe('chat loading and generation', () => {
  const model = LLMS[0]

  beforeEach(() => {
    vi.stubGlobal('navigator', { gpu: { requestAdapter: vi.fn().mockResolvedValue({}) } })
  })

  it('reports loading without a known total, clears progress on success, and streams a reply', async () => {
    vi.stubGlobal('location', { href: 'http://localhost/' })
    loadLiteRtLm.mockResolvedValue(undefined)
    const { createChat } = await import('../src/engines/llm')
    const { telemetry } = await import('../src/engines/runtime')
    createEngine.mockImplementation(({ onModelLoadProgress }) => {
      onModelLoadProgress({ loadedBytes: 100 })
      expect(telemetry.progress).toEqual({ label: model.label, loaded: 100, total: 0 })
      return { createConversation: async () => ({
        sendMessageStream: () => new ReadableStream({
          start(controller) {
            controller.enqueue({ content: 'Hola' })
            controller.close()
          },
        }),
      }) }
    })
    const chat = await createChat(model, 'Test')
    expect(telemetry.progress).toBeNull()
    const reply = vi.fn()
    await expect(chat.send('Hola', reply)).resolves.toBe('Hola')
    expect(reply).toHaveBeenCalledWith('Hola')
  })

  it('clears progress after an engine error and allows the same model to retry', async () => {
    vi.stubGlobal('location', { href: 'http://localhost/' })
    loadLiteRtLm.mockResolvedValueOnce(undefined).mockImplementation(() => {
      throw new Error('LiteRT-LM is already loading / loaded.')
    })
    const { createChat } = await import('../src/engines/llm')
    const { telemetry } = await import('../src/engines/runtime')
    createEngine.mockImplementationOnce(({ onModelLoadProgress }) => {
      onModelLoadProgress({ loadedBytes: 100, totalBytes: 1000 })
      throw new Error('No GPU adapter found.')
    }).mockResolvedValueOnce({ createConversation: async () => ({
      sendMessageStream: () => new ReadableStream({ start: (controller) => controller.close() }),
    }) })
    await expect(createChat(model, 'Test')).rejects.toThrow('El chat local requiere un adaptador WebGPU activo')
    expect(telemetry.progress).toBeNull()
    const chat = await createChat(model, 'Test')
    expect(loadLiteRtLm).toHaveBeenCalledTimes(1)
    const reply = vi.fn()
    await expect(chat.send('Hola', reply)).resolves.toBe('')
    expect(reply).not.toHaveBeenCalled()
  })

  it('allows retry when loading the LiteRT-LM runtime itself fails', async () => {
    vi.stubGlobal('location', { href: 'http://localhost/' })
    loadLiteRtLm.mockRejectedValueOnce(new Error('Runtime download failed')).mockResolvedValueOnce(undefined)
    createEngine.mockResolvedValue({ createConversation: async () => ({}) })
    const { createChat } = await import('../src/engines/llm')
    await expect(createChat(model, 'Test')).rejects.toThrow(/No se pudo descargar Qwen3 0\.6B.*Reintentar/)
    await expect(createChat(model, 'Test')).resolves.toHaveProperty('send')
    expect(loadLiteRtLm).toHaveBeenCalledTimes(2)
  })

  it('distinguishes blocked model download errors from generation failures even after re-formatting', async () => {
    vi.stubGlobal('location', { href: 'http://localhost/' })
    loadLiteRtLm.mockResolvedValue(undefined)
    createEngine.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const { createChat, formatLlmError } = await import('../src/engines/llm')
    let downloadErr: unknown
    try {
      await createChat(model, 'Test')
    } catch (e) {
      downloadErr = e
    }
    const shownDownload = formatLlmError(downloadErr, model.label)
    expect(shownDownload).toMatch(/No se pudo descargar Qwen3 0\.6B.*Tu mensaje se conservó.*Reintentar/i)
    expect(shownDownload).not.toMatch(/No se pudo completar la respuesta/i)

    createEngine.mockResolvedValueOnce({
      createConversation: async () => ({
        sendMessageStream: () => new ReadableStream({
          start: (controller) => controller.error(new Error('Token id -1 is out of range. Vocab size is 262144')),
        }),
        close: async () => {},
      }),
      close: async () => {},
    })
    const chat = await createChat(model, 'Test')
    let genErr: unknown
    try {
      await chat.send('Hola', () => {})
    } catch (e) {
      genErr = e
    }
    const shownGen = formatLlmError(genErr, model.label)
    expect(shownGen).toMatch(/error interno de generación.*Tu mensaje se conservó.*Reintentar/i)
    expect(shownGen).not.toMatch(/No se pudo descargar/i)
  })

  it('cancels a stalled stream and returns the partial reply', async () => {
    vi.stubGlobal('location', { href: 'http://localhost/' })
    loadLiteRtLm.mockResolvedValue(undefined)
    const cancel = vi.fn()
    createEngine.mockResolvedValue({ createConversation: async () => ({
      sendMessageStream: () => new ReadableStream({
        start: (controller) => controller.enqueue({ content: 'Hola' }),
        cancel,
      }),
    }) })
    const { createChat } = await import('../src/engines/llm')
    const chat = await createChat(model, 'Test')
    const result = chat.send('Hola', () => chat.stop())
    await expect(result).resolves.toBe('Hola')
    expect(chat.spent).toBe(true)
    expect(cancel).toHaveBeenCalledOnce()
  })
})
