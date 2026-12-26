import { Engine, loadLiteRtLm } from '@litert-lm/core'
import { isLooping } from '../lib/analysis'
import { assetUrl, probeWebGpu, publish } from './runtime'

let current: { key: string; engine: Promise<Engine> } | null = null

export function formatLlmError(error: unknown, modelLabel?: string): string {
  const raw = error instanceof Error ? error.message : String(error)
  if (/out of memory|oom|allocation|memory/i.test(raw)) {
    return `No hubo suficiente memoria para cargar ${modelLabel ?? 'el modelo'}. Prueba con SmolLM2 135M o Qwen3 0.6B.`
  }
  if (/failed to fetch|network|http \d+/i.test(raw)) {
    return `No se pudo descargar ${modelLabel ?? 'el modelo'}. Verifica tu conexión e inténtalo de nuevo.`
  }
  if (/no gpu adapter|webgpu/i.test(raw)) {
    return 'El chat local requiere un adaptador WebGPU activo (Chrome o Edge con aceleración por hardware). Las herramientas de visión y audio sí funcionan en CPU.'
  }
  return raw
}

function loadEngine(model: string | Blob, key: string, label: string): Promise<Engine> {
  if (current?.key === key) return current.engine
  const previous = current?.engine
  const engine = (async () => {
    if (!(await probeWebGpu())) {
      throw new Error('No GPU adapter found.')
    }
    await previous?.then((e) => e.close()).catch(() => {})
    await loadLiteRtLm(assetUrl('wasm-lm/'))
    try {
      const created = await Engine.create({
        model,
        maxNumTokens: 4096,
        onModelLoadProgress: ({ loadedBytes, totalBytes = 0 }) => {
          if (totalBytes > 0 && loadedBytes >= totalBytes) {
            publish({ progress: { label: `${label} (inicializando)`, loaded: totalBytes, total: totalBytes } })
          } else if (loadedBytes > 0) {
            publish({ progress: { label, loaded: loadedBytes, total: totalBytes } })
          }
        },
      })
      publish({ lastModel: label, backend: 'webgpu' })
      return created
    } finally {
      publish({ progress: null })
    }
  })().catch((e) => {
    current = null
    publish({ progress: null })
    throw new Error(formatLlmError(e, label))
  })
  current = { key, engine }
  return engine
}

export interface Chat {
  send(text: string, onText: (full: string) => void): Promise<string>
  stop(): void
  close(): void
  /** Set once generation was cancelled: the conversation cannot take more turns. */
  spent: boolean
}

/** Removes the reasoning block some models emit before the answer. */
export const stripThinking = (text: string) => text.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trimStart()

export async function createChat(
  model: { url: string; label: string } | File,
  system: string,
): Promise<Chat> {
  const isFile = model instanceof File
  const engine = await loadEngine(
    isFile ? model : model.url,
    isFile ? `${model.name}:${model.size}` : model.url,
    isFile ? model.name : model.label,
  )
  const conversation = await engine.createConversation({
    systemMessage: system,
    thinkingConfig: { enableThinking: false },
    sessionConfig: { maxOutputTokens: 1024 },
  })
  const chat: Chat = {
    spent: false,
    async send(text, onText) {
      let answer = ''
      for await (const chunk of conversation.sendMessageStream(text)) {
        const content = chunk.content
        if (typeof content === 'string') answer += content
        else for (const item of content ?? []) if ('text' in item) answer += item.text
        onText(stripThinking(answer))
        // Leaving the loop early cancels the generation.
        if (isLooping(answer)) {
          chat.spent = true
          break
        }
      }
      return stripThinking(answer)
    },
    stop: () => {
      chat.spent = true
      conversation.cancel()
    },
    close: () => void conversation.close(),
  }
  return chat
}
