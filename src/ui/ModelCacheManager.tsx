import { Database, X } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { clearCachedChatModels, deleteCachedChatModel, listCachedChatModels } from '../engines/llm'
import { clearCachedAppModels, deleteCachedAppModel, listCachedAppModels } from '../engines/runtime'
import { Button } from './common'

type CachedModel = {
  store: 'app' | 'chat'
  id: string
  label: string
  bytes?: number
  files?: number
  totalFiles?: number
}

const size = new Intl.NumberFormat('es', { style: 'unit', unit: 'megabyte', maximumFractionDigits: 1 })

export function ModelCacheManager() {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const description = useId()
  const [models, setModels] = useState<CachedModel[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')

  async function update(action?: () => Promise<void>, done = '') {
    setBusy(true)
    setError('')
    setStatus('')
    try {
      if (action) await action()
      setStatus(done)
    } catch {
      setError('No se pudo completar el borrado. Vuelve a intentarlo.')
    }
    try {
      const [app, chat] = await Promise.all([listCachedAppModels(), listCachedChatModels()])
      setModels([
        ...app.map((model): CachedModel => ({ ...model, store: 'app' })),
        ...chat.map((model): CachedModel => ({ ...model, store: 'chat' })),
      ].sort((a, b) => a.label.localeCompare(b.label, 'es')))
    } catch {
      setModels(null)
      setError('No se pudo consultar la caché. Vuelve a intentarlo.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button onClick={() => { dialog.current?.showModal(); if (!busy) void update() }} aria-haspopup="dialog">
        <Database size={16} aria-hidden="true" /> Modelos
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby={title}
        aria-describedby={description}
        className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-auto rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100 backdrop:bg-slate-950/75"
      >
        <header className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 id={title} className="text-lg font-semibold">Modelos en caché</h2>
            <p id={description} className="mt-1 text-sm text-slate-300">
              Descargas guardadas en este navegador. Si borras un modelo, volverá a descargarse cuando haga falta.
            </p>
          </div>
          <Button onClick={() => dialog.current?.close()} aria-label="Cerrar gestor de modelos">
            <X size={16} aria-hidden="true" />
          </Button>
        </header>

        <div role="status" className="text-sm text-slate-300">
          {busy ? 'Actualizando la caché…' : status}
        </div>
        {error && <p role="alert" className="mb-3 text-sm text-rose-200">{error}</p>}
        {models && models.length === 0 && !busy && <p className="rounded-xl bg-slate-800/70 p-3 text-sm text-slate-300">Todavía no hay modelos en caché.</p>}
        {!!models?.length && (
          <ul className="mt-2 divide-y divide-slate-700 rounded-xl border border-slate-700">
            {models.map((model) => (
              <li key={`${model.store}:${model.id}`} className="flex items-center justify-between gap-3 p-3">
                <div className="min-w-0">
                  <p className="break-words text-sm font-medium">{model.label}</p>
                  <p className="text-xs text-slate-300">
                    {model.store === 'chat' ? 'Chat' : 'Visión y audio'}
                    {model.bytes !== undefined && ` · ${model.bytes < 100_000 ? '<0,1 MB' : size.format(model.bytes / 1e6)}`}
                    {model.files !== model.totalFiles && ` · ${model.files} de ${model.totalFiles} archivos`}
                  </p>
                </div>
                <Button
                  disabled={busy}
                  aria-label={`Borrar ${model.label} de la caché`}
                  onClick={() => void update(
                    () => model.store === 'chat' ? deleteCachedChatModel(model.id) : deleteCachedAppModel(model.id),
                    `${model.label} se borró de la caché.`,
                  )}
                >Borrar</Button>
              </li>
            ))}
          </ul>
        )}
        <footer className="mt-4 flex flex-wrap justify-between gap-2">
          <Button disabled={busy} onClick={() => void update()}>Actualizar</Button>
          <Button
            disabled={busy || !models?.length}
            className="text-rose-200"
            onClick={() => void update(async () => {
              const results = await Promise.allSettled([clearCachedAppModels(), clearCachedChatModels()])
              if (results.some((result) => result.status === 'rejected')) throw new Error('No se pudo vaciar la caché')
            }, 'Se vació la caché de modelos.')}
          >Vaciar caché</Button>
        </footer>
      </dialog>
    </>
  )
}
