import { Engine, loadLiteRtLm } from '@litert-lm/core'
import { isLooping } from '../lib/analysis'
import { assetUrl, publish } from './runtime'

let current: { key: string; engine: Promise<Engine> } | null = null

function loadEngine(model: string | Blob, key: string, label: string): Promise<Engine> {
  if (current?.key === key) return current.engine
  const previous = current?.engine
  const engine = (async () => {
    await previous?.then((e) => e.close()).catch(() => {})
    await loadLiteRtLm(assetUrl('wasm-lm/'))
    return Engine.create({
      model,
      maxNumTokens: 4096,
      onModelLoadProgress: ({ loadedBytes, totalBytes = 0 }) =>
        publish({ progress: loadedBytes < totalBytes ? { label, loaded: loadedBytes, total: totalBytes } : null }),
    })
  })().catch((e) => {
    current = null
    publish({ progress: null })
    throw e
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
