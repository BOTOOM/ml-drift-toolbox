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

export interface ClosableEngine {
  close(): Promise<void>
}

interface TrackedConversation {
  close(): Promise<void>
}

interface ManagedEntry<TEngine extends ClosableEngine> {
  key: string
  engine: TEngine
  conversations: Set<TrackedConversation>
}

/**
 * Serializes engine load/switch/release transitions and guarantees every
 * conversation bound to an engine finishes closing before `engine.close()` runs.
 */
export function createEngineManager<TEngine extends ClosableEngine, TArgs extends unknown[]>(
  factory: (...args: TArgs) => Promise<TEngine>,
  afterClose: () => Promise<void> = () => new Promise<void>((r) => setTimeout(r, 0)),
) {
  let current: ManagedEntry<TEngine> | null = null
  let queue: Promise<void> = Promise.resolve()

  function serialize<T>(work: () => Promise<T>): Promise<T> {
    const run = queue.then(work, work)
    queue = run.then(() => undefined, () => undefined)
    return run
  }

  async function closeEntry(entry: ManagedEntry<TEngine>): Promise<void> {
    const pending = [...entry.conversations]
    if (pending.length) {
      await Promise.allSettled(pending.map((c) => c.close()))
    }
    try {
      await entry.engine.close()
    } finally {
      await afterClose()
    }
  }

  function trackOnEntry(entry: ManagedEntry<TEngine>, closeConversation: () => Promise<void>): () => Promise<void> {
    let closing: Promise<void> | null = null
    const handle: TrackedConversation = {
      close() {
        closing ??= Promise.resolve()
          .then(closeConversation)
          .catch(() => {})
          .finally(() => {
            entry.conversations.delete(handle)
          })
        return closing
      },
    }
    entry.conversations.add(handle)
    return () => handle.close()
  }

  async function ensureEntry(key: string, ...args: TArgs): Promise<ManagedEntry<TEngine>> {
    if (current?.key === key) return current
    if (current) {
      const previous = current
      current = null
      await closeEntry(previous).catch(() => {})
    }
    const engine = await factory(...args)
    const entry: ManagedEntry<TEngine> = { key, engine, conversations: new Set() }
    current = entry
    return entry
  }

  return {
    acquire(key: string, ...args: TArgs): Promise<TEngine> {
      return serialize(async () => (await ensureEntry(key, ...args)).engine)
    },
    openConversation<TConv>(
      key: string,
      args: TArgs,
      create: (engine: TEngine) => Promise<{ value: TConv; close: () => Promise<void> }>,
    ): Promise<{ value: TConv; close: () => Promise<void> }> {
      return serialize(async () => {
        const entry = await ensureEntry(key, ...args)
        const created = await create(entry.engine)
        const close = trackOnEntry(entry, created.close)
        return { value: created.value, close }
      })
    },
    trackConversation(engine: TEngine, closeConversation: () => Promise<void>): () => Promise<void> {
      if (current?.engine === engine) return trackOnEntry(current, closeConversation)
      let closing: Promise<void> | null = null
      return () => {
        closing ??= Promise.resolve().then(closeConversation).catch(() => {})
        return closing
      }
    },
    release(): Promise<void> {
      return serialize(async () => {
        if (!current) return
        const previous = current
        current = null
        await closeEntry(previous).catch(() => {})
      })
    },
  }
}

let runtime: ReturnType<typeof loadLiteRtLm> | undefined
let loadingToken = 0

class LlmError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'LlmError'
  }
}

function collectErrorText(error: unknown): string {
  const parts: string[] = []
  let cur: unknown = error
  const seen = new Set<unknown>()
  while (cur && !seen.has(cur)) {
    seen.add(cur)
    if (cur instanceof Error) {
      if (cur.message) parts.push(cur.message)
      cur = cur.cause
    } else {
      parts.push(String(cur))
      break
    }
  }
  return parts.join(' | ')
}

export function formatLlmError(error: unknown, modelLabel?: string): string {
  if (error instanceof LlmError) return error.message
  const raw = collectErrorText(error)
  if (/token id|out of range|vocab size|sampler|invalid_argument/i.test(raw)) {
    return `El modelo ${modelLabel ?? 'local'} devolvió un error interno de generación. Tu mensaje se conservó en el campo de texto: pulsa «Reintentar», usa «Nueva conversación» para reiniciar el chat o cambia de modelo.`
  }
  if (/device was lost|webgpu_device_lost/i.test(raw)) {
    return `Se perdió el dispositivo WebGPU al ejecutar ${modelLabel ?? 'el modelo'}. Tu mensaje se conservó en el campo de texto: pulsa «Reintentar», recarga la pestaña si persiste o cambia a un modelo más ligero.`
  }
  if (/out of memory|oom|allocation|memory/i.test(raw)) {
    return `No hubo suficiente memoria para cargar ${modelLabel ?? 'el modelo'}. Tu mensaje se conservó en el campo de texto: cambia a SmolLM2 135M o Qwen3 0.6B y vuelve a enviarlo.`
  }
  if (/failed to fetch|load failed|network|err_blocked|err_failed|http \d+|status\s+\d{3}|download|cors|no se pudo descargar/i.test(raw)) {
    return `No se pudo descargar ${modelLabel ?? 'el modelo'} (red o descarga bloqueada). Tu mensaje se conservó en el campo de texto: verifica tu conexión o permisos de red y pulsa «Reintentar».`
  }
  if (/no gpu adapter|webgpu/i.test(raw)) {
    return 'El chat local requiere un adaptador WebGPU activo (Chrome o Edge con aceleración por hardware). Las herramientas de visión y audio sí funcionan en CPU.'
  }
  return `No se pudo completar la respuesta con ${modelLabel ?? 'el modelo local'}. Tu mensaje se conservó en el campo de texto: pulsa «Reintentar», usa «Nueva conversación» para reiniciar el chat o cambia de modelo.`
}

const engineManager = createEngineManager(async (model: string | Blob, label: string): Promise<Engine> => {
  const token = ++loadingToken
  try {
    if (await probeWebGpu() !== 'available') throw new Error('No GPU adapter found.')
    runtime ??= loadLiteRtLm(assetUrl('wasm-lm/')).catch((error) => {
      runtime = undefined
      throw error
    })
    await runtime
    return await Engine.create({
      model,
      maxNumTokens: 4096,
      onModelLoadProgress: ({ loadedBytes, totalBytes = 0 }) => {
        if (loadingToken === token && loadedBytes > 0) {
          const initializing = totalBytes > 0 && loadedBytes >= totalBytes
          publish({ progress: { label: initializing ? `${label} (inicializando)` : label, loaded: initializing ? totalBytes : loadedBytes, total: totalBytes } })
        }
      },
    })
  } catch (e) {
    throw new LlmError(formatLlmError(e, label), { cause: e })
  } finally {
    if (loadingToken === token) publish({ progress: null })
  }
})

export function releaseChatEngine(): Promise<void> {
  return engineManager.release()
}

export interface Chat {
  send(text: string, onText: (full: string) => void): Promise<string>
  stop(): void
  close(): Promise<void>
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

/**
 * Builds conversation settings compatible with every bundled model (including
 * Gemma 4 E2B's 262k vocabulary): preserves each model's native sampler
 * metadata instead of overriding `samplerConfig` with partial Top-P params.
 */
export function buildConversationConfig(system: string) {
  return {
    systemMessage: system,
    thinkingConfig: { enableThinking: false, thinkingTokenBudget: 0 },
    sessionConfig: { maxOutputTokens: 1024 },
  }
}

export async function createChat(
  model: { url: string; label: string } | File,
  system: string,
  _options: ChatOptions = {},
): Promise<Chat> {
  const isFile = model instanceof File
  let cancelStream: (() => Promise<void>) | undefined
  const { value: conversation, close: closeTracked } = await engineManager.openConversation(
    isFile ? `${model.name}:${model.size}` : model.url,
    [isFile ? model : model.url, isFile ? model.name : model.label],
    async (engine) => {
      const created = await engine.createConversation(buildConversationConfig(system))
      return {
        value: created,
        close: async () => {
          await cancelStream?.().catch(() => {})
          await created.close()
        },
      }
    },
  )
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
    close: () => {
      chat.spent = true
      return closeTracked()
    },
  }
  return chat
}
