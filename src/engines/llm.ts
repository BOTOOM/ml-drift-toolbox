import { Engine, loadLiteRtLm } from '@litert-lm/core'
import { getDefaultModelCache } from '@litert-lm/core/model-cache'
import { isLooping } from '../lib/analysis'
import { LLMS } from './models'
import { assetUrl, probeWebGpu, publish } from './runtime'

export async function listCachedChatModels() {
  const cached = (await getDefaultModelCache()?.list()) ?? []
  return cached.map(({ key, url, hfPath, size }) => ({
    id: key,
    label: LLMS.find((model) => model.url === url || model.url === key)?.label
      ?? (hfPath ?? url)?.split('/').pop() ?? 'Modelo de chat',
    bytes: size,
  }))
}

export async function deleteCachedChatModel(id: string): Promise<void> {
  await getDefaultModelCache()?.delete(id)
}

export async function clearCachedChatModels(): Promise<void> {
  await getDefaultModelCache()?.clear()
}

let current: { key: string; engine: Promise<Engine> } | null = null
let runtime: ReturnType<typeof loadLiteRtLm> | undefined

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
  const engine: Promise<Engine> = (async () => {
    if (await probeWebGpu() !== 'available') throw new Error('No GPU adapter found.')
    await previous?.then((e) => e.close()).catch(() => {})
    runtime ??= loadLiteRtLm(assetUrl('wasm-lm/')).catch((error) => {
      runtime = undefined
      throw error
    })
    await runtime
    return Engine.create({
      model,
      maxNumTokens: 4096,
      onModelLoadProgress: ({ loadedBytes, totalBytes = 0 }) => {
        if (current?.engine === engine && loadedBytes > 0) {
          const initializing = totalBytes > 0 && loadedBytes >= totalBytes
          publish({ progress: { label: initializing ? `${label} (inicializando)` : label, loaded: initializing ? totalBytes : loadedBytes, total: totalBytes } })
        }
      },
    })
  })().catch((e) => {
    if (current?.engine === engine) {
      publish({ progress: null })
      current = null
    }
    throw new Error(formatLlmError(e, label), { cause: e })
  }).finally(() => {
    if (current?.engine === engine) publish({ progress: null })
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

export const TARGET_LANGUAGE_LABELS: Record<string, string> = {
  español: 'Spanish (español)',
  inglés: 'English',
  portugués: 'Portuguese (português)',
  francés: 'French (français)',
  alemán: 'German (Deutsch)',
  italiano: 'Italian (italiano)',
  chino: 'Chinese (中文)',
  japonés: 'Japanese (日本語)',
}

export function buildTranslationSystem(baseSystem: string, target: string): string {
  const label = TARGET_LANGUAGE_LABELS[target] ?? target
  return [
    baseSystem.trim(),
    `Target language: ${label}.`,
    `Translate EVERY sentence completely into ${label}. Never leave words or phrases in the source language and never mix languages.`,
    'Preserve numbers, dates, and times literally without adding AM/PM or details not present in the source.',
    'Output ONLY the translation with no preamble, notes, or quotes.',
  ].join(' ')
}

export function buildTranslationPrompt(text: string, target: string): string {
  const label = TARGET_LANGUAGE_LABELS[target] ?? target
  return `Translate the following text completely into ${label}. Write ONLY the translation in ${label}:\n\n"""\n${text.trim()}\n"""`
}

export interface ChatOptions {
  translator?: boolean
}

export async function createChat(
  model: { url: string; label: string } | File,
  system: string,
  options: ChatOptions = {},
): Promise<Chat> {
  const isFile = model instanceof File
  const engine = await loadEngine(
    isFile ? model : model.url,
    isFile ? `${model.name}:${model.size}` : model.url,
    isFile ? model.name : model.label,
  )
  const conversation = await engine.createConversation({
    systemMessage: system,
    thinkingConfig: { enableThinking: false, thinkingTokenBudget: 0 },
    samplerConfig: options.translator
      ? { temperature: 0.15, p: 0.85 }
      : { temperature: 0.3, p: 0.9 },
    sessionConfig: { maxOutputTokens: 1024 },
  })
  let cancelStream: (() => Promise<void>) | undefined
  const chat: Chat = {
    spent: false,
    async send(text, onText) {
      let answer = ''
      const reader = conversation.sendMessageStream(text).getReader()
      cancelStream = () => reader.cancel()
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done || chat.spent) break
          const content = value.content
          if (typeof content === 'string') answer += content
          else for (const item of content ?? []) if ('text' in item) answer += item.text
          onText(stripThinking(answer))
          if (isLooping(answer)) {
            chat.stop()
            break
          }
        }
      } finally {
        cancelStream = undefined
        reader.releaseLock()
      }
      return stripThinking(answer)
    },
    stop: () => {
      chat.spent = true
      void cancelStream?.().catch(() => {})
    },
    close: () => void conversation.close(),
  }
  return chat
}
