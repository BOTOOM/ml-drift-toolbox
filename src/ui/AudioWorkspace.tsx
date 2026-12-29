import { AudioLines, Download, FileAudio, Mic, Play, RotateCcw, Sparkles, Square, Users } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { decodeAudio, loadSoundClassifier, loadTranscriber, type SoundEvent, type Utterance, type WhisperLanguage, type WhisperSize } from '../engines/audio'
import type { AudioExample, Sample } from '../tools/catalog'
import { Button, Card, CopyButton, download, errorText, Field, fileButtonClass, fileLabelFocus, formatProgressText, inputClass, ProgressBar, Stat, Steps, useDownloadProgress } from './common'
import { sampleUrl } from './samples'

const COLORS = ['text-signal-ink', 'text-[#1d4ed8]', 'text-[#166534]', 'text-[#86198f]', 'text-[#7c5c00]', 'text-[#0f6674]']
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const clockPrecise = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`

function formatEventLabels(labels: SoundEvent['labels']) {
  const meaningful = labels.filter((l) => l.score >= 0.01)
  const list = meaningful.length ? meaningful : labels.slice(0, 1)
  return list.map((l) => `${l.label} ${(l.score * 100).toFixed(0)}%`).join(' · ')
}

export function formatMicError(error: unknown): string {
  const name = error instanceof DOMException ? error.name : error instanceof Error ? error.name : ''
  const raw = error instanceof Error ? error.message : String(error)
  const text = `${name} ${raw}`
  if (/NotFoundError|DevicesNotFoundError|requested device not found|no device/i.test(text)) {
    return 'No se encontró ningún micrófono disponible en este equipo. Puedes subir un archivo de audio o video en su lugar.'
  }
  if (/NotAllowedError|PermissionDeniedError|permission denied|permission dismissed/i.test(text)) {
    return 'El navegador no tiene permiso para usar el micrófono. Concede el permiso en la barra de direcciones o sube un archivo de audio o video.'
  }
  if (/NotReadableError|TrackStartError|could not start|in use/i.test(text)) {
    return 'No se pudo iniciar el micrófono porque está ocupado por otra aplicación. Ciérrala o sube un archivo de audio o video.'
  }
  if (/SecurityError|mediaDevices|secure context/i.test(text)) {
    return 'Este navegador no permite grabar con micrófono en este contexto. Sube un archivo de audio o video en su lugar.'
  }
  return 'No se pudo abrir el micrófono. Revisa el dispositivo y los permisos, o sube un archivo de audio o video en su lugar.'
}

export function AudioWorkspace({ task, diarize = false, sample, examples }: { task: 'transcribe' | 'sounds'; diarize?: boolean; sample?: Sample; examples?: AudioExample[] }) {
  const list: AudioExample[] = examples?.length
    ? examples
    : sample
      ? [{ sample, label: 'Audio de ejemplo', description: 'Audio incluido para probar la herramienta.' }]
      : []
  const [clip, setClip] = useState<{ url: string; name: string; description?: string; objectUrl?: boolean } | null>(null)
  const [language, setLanguage] = useState<WhisperLanguage>('auto')
  const [size, setSize] = useState<WhisperSize>('whisperTiny')
  const [speakers, setSpeakers] = useState(0)
  const [names, setNames] = useState<Record<number, string>>({})
  const [edits, setEdits] = useState<Record<number, string>>({})
  const [utterances, setUtterances] = useState<Utterance[] | null>(null)
  const [complete, setComplete] = useState(false)
  const [events, setEvents] = useState<SoundEvent[] | null>(null)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const recorder = useRef<MediaRecorder | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const stopAtRef = useRef<number | null>(null)
  const clipUrlRef = useRef<string | null>(null)
  const runId = useRef(0)
  const [recording, setRecording] = useState(false)
  const progress = useDownloadProgress()

  useEffect(() => () => {
    runId.current++
    recorder.current?.stream.getTracks().forEach((t) => t.stop())
    if (clipUrlRef.current) URL.revokeObjectURL(clipUrlRef.current)
  }, [])

  function useClip(url: string, name: string, objectUrl = false, description?: string) {
    runId.current++
    stopAtRef.current = null
    if (clipUrlRef.current) URL.revokeObjectURL(clipUrlRef.current)
    clipUrlRef.current = objectUrl ? url : null
    setClip({ url, name, description, objectUrl })
    setUtterances(null)
    setComplete(false)
    setEdits({})
    setEvents(null)
    setNames({})
    setStatus('')
    setError('')
  }

  function loadExample(example: AudioExample) {
    void sampleUrl(example.sample)
      .then((url) => {
        if (example.language) setLanguage(example.language)
        useClip(url, example.label, false, example.description)
      })
      .catch((e) => setError(errorText(e)))
  }

  function seekTo(seconds: number, endSeconds?: number) {
    const el = audioRef.current
    if (!el) return
    stopAtRef.current = endSeconds !== undefined && endSeconds > seconds ? endSeconds : null
    el.currentTime = Math.max(0, seconds)
    void el.play().catch(() => {})
  }

  async function toggleRecording() {
    if (recording) {
      recorder.current?.stop()
      return
    }
    setError('')
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError(formatMicError(new Error('mediaDevices unavailable')))
        return
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const chunks: Blob[] = []
      const media = new MediaRecorder(stream)
      media.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data)
      }
      media.onstop = () => {
        stream.getTracks().forEach((t) => t.stop())
        setRecording(false)
        const blob = new Blob(chunks, { type: media.mimeType || 'audio/webm' })
        if (blob.size === 0) {
          setError('La grabación quedó vacía. Mantén el micrófono activo al menos un segundo.')
          return
        }
        useClip(URL.createObjectURL(blob), 'Grabación', true)
      }
      media.start()
      recorder.current = media
      setRecording(true)
    } catch (e) {
      setError(formatMicError(e))
    }
  }

  async function run() {
    if (!clip || recording) return
    const id = ++runId.current
    const active = () => runId.current === id
    setError('')
    setUtterances(null)
    setComplete(false)
    setEdits({})
    setEvents(null)
    setStatus('Cargando modelos (la primera vez se descargan)…')
    try {
      const response = await fetch(clip.url)
      if (!response.ok) throw new Error(`No se pudo cargar el audio (HTTP ${response.status})`)
      const audio = await decodeAudio(await response.arrayBuffer())
      if (!active()) return
      if (task === 'sounds') {
        const classify = await loadSoundClassifier()
        if (!active()) return
        setStatus('Analizando sonidos…')
        const result = await classify(audio)
        if (active()) setEvents(result)
      } else {
        const transcribe = await loadTranscriber(size, diarize)
        if (!active()) return
        const final = await transcribe(
          audio,
          language,
          speakers,
          (partial, done, total) => {
            if (!active()) return
            setUtterances(partial)
            setStatus(`Transcribiendo fragmento ${done} de ${total}…`)
          },
          (stage) => {
            if (active()) setStatus(stage)
          },
        )
        if (active()) {
          setUtterances(final)
          setComplete(true)
        }
      }
    } catch (e) {
      console.error(e)
      if (active()) setError(errorText(e))
    } finally {
      if (active()) setStatus('')
    }
  }

  const speakerName = (i: number) => names[i] || `Persona ${i + 1}`
  const turnText = (u: Utterance, idx: number) => edits[idx] ?? u.text
  const isTurnEdited = (u: Utterance, idx: number) => idx in edits && edits[idx] !== u.text
  const editedCount = (utterances ?? []).filter((u, idx) => isTurnEdited(u, idx)).length
  const found = [...new Set(utterances?.map((u) => u.speaker))].sort((a, b) => a - b)
  const transcript = (utterances ?? []).map((u, idx) => `[${clock(u.start)}] ${diarize ? `${speakerName(u.speaker)}: ` : ''}${turnText(u, idx)}`).join('\n')
  const soundsText = (events ?? []).map((e) => `[${clockPrecise(e.time)}] ${formatEventLabels(e.labels)}`).join('\n')
  const topSounds = [...(events ?? []).reduce((m, e) => m.set(e.labels[0].label, (m.get(e.labels[0].label) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1])
  const canExportTranscript = complete && !status && (utterances?.length ?? 0) > 0
  const transcriptTitle = !utterances ? 'Transcripción'
    : complete ? 'Transcripción'
    : status ? 'Transcripción parcial (en progreso)'
    : 'Transcripción parcial (incompleta)'

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_260px] xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {list.map((ex) => (
            <Button
              key={`${ex.sample}-${ex.label}`}
              variant={clip?.name === ex.label ? 'active' : 'ghost'}
              disabled={!!status || recording}
              title={ex.description}
              onClick={() => loadExample(ex)}
            >
              <Sparkles size={16} /> {list.length === 1 ? `Ejemplo: ${ex.label}` : ex.label}
            </Button>
          ))}
          <label className={`${fileLabelFocus} ${fileButtonClass} ${status || recording ? 'pointer-events-none opacity-40' : ''}`}>
            <FileAudio size={16} /> Subir audio o video
            <input
              type="file"
              accept="audio/*,video/*"
              className="sr-only"
              disabled={!!status || recording}
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) useClip(URL.createObjectURL(file), file.name, true)
                e.target.value = ''
              }}
            />
          </label>
          <Button variant={recording ? 'active' : 'ghost'} disabled={!!status} onClick={toggleRecording}>
            {recording ? <Square size={16} /> : <Mic size={16} />} {recording ? 'Detener grabación' : 'Grabar'}
          </Button>
          <Button variant="primary" className="w-full sm:ml-auto sm:w-auto sm:min-w-44" disabled={!clip || !!status || recording} onClick={run}>
            <AudioLines size={16} /> {task === 'sounds' ? 'Detectar sonidos' : 'Transcribir'}
          </Button>
        </div>

        <Card title={clip?.name ?? 'Audio'}>
          {clip ? (
            <>
              {clip.description && <p className="mb-2 text-xs text-muted">{clip.description}</p>}
              <audio
                ref={audioRef}
                controls
                src={clip.url}
                className="w-full"
                onTimeUpdate={(e) => {
                  const end = stopAtRef.current
                  if (end !== null && e.currentTarget.currentTime >= end) {
                    stopAtRef.current = null
                    e.currentTarget.pause()
                  }
                }}
              />
            </>
          ) : (
            <p className="text-sm text-muted">{list.length ? 'Elige un ejemplo de arriba, sube un archivo o graba con el micrófono.' : 'Sube un archivo o graba con el micrófono.'}</p>
          )}
          {status && (
            <div role="status" className="mt-3 space-y-2 font-mono text-xs">
              <p>{progress ? formatProgressText(progress) : status}</p>
              <ProgressBar label="Progreso" percent={progress?.total ? Math.min(100, (progress.loaded / progress.total) * 100) : null} />
            </div>
          )}
          {error && <p className="mt-3 border-l-2 border-danger bg-panel p-3 text-sm text-danger">{error}</p>}
        </Card>

        {utterances && (
          <Card title={transcriptTitle}>
            {!complete && (
              <p role="status" className="mb-3 border-l-2 border-signal bg-panel px-3 py-2 text-xs">
                {status
                  ? 'Transcripción en curso: espera a que termine para editar, copiar o descargar el acta completa.'
                  : 'Transcripción incompleta: no se completaron todos los fragmentos. Vuelve a transcribir antes de exportar.'}
              </p>
            )}
            {utterances.length === 0 && !status && <p className="text-sm text-muted">No se detectó voz.</p>}
            {complete && utterances.length > 0 && (
              <p className="mb-3 text-xs text-muted">
                Reproduce cada turno y corrige el texto antes de copiar o descargar; la transcripción original del modelo se conserva para restaurarla.
              </p>
            )}
            <ul className="divide-y divide-line border-y border-line bg-panel">
              {utterances.map((u, idx) => {
                const edited = isTurnEdited(u, idx)
                const value = turnText(u, idx)
                return (
                  <li key={`${u.start}-${idx}`} className="px-3 py-3 text-base leading-relaxed">
                    <div className="mb-1.5 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => seekTo(u.start, u.end)}
                        title={`Escuchar turno (${clock(u.start)} – ${clock(u.end)})`}
                        className="inline-flex min-h-7 cursor-pointer items-center gap-1 font-mono text-xs text-muted underline-offset-4 hover:text-ink hover:underline"
                      >
                        <Play size={11} /> {clock(u.start)}
                      </button>
                      {diarize && <span className={`font-semibold ${COLORS[u.speaker % COLORS.length]}`}>{speakerName(u.speaker)}</span>}
                      {edited && (
                        <>
                          <span className="label text-signal-ink">Editado</span>
                          <button
                            type="button"
                            className="ml-auto inline-flex cursor-pointer items-center gap-1 text-xs text-muted hover:text-ink"
                            onClick={() =>
                              setEdits((prev) => {
                                const next = { ...prev }
                                delete next[idx]
                                return next
                              })
                            }
                          >
                            <RotateCcw size={12} /> Restaurar original
                          </button>
                        </>
                      )}
                    </div>
                    {complete ? (
                      <textarea
                        aria-label={`Texto del turno ${idx + 1}`}
                        rows={Math.max(2, Math.ceil(value.length / 78))}
                        className={`${inputClass} w-full resize-y leading-relaxed`}
                        value={value}
                        onChange={(e) => {
                          const nextVal = e.target.value
                          setEdits((prev) => {
                            if (nextVal === u.text) {
                              const next = { ...prev }
                              delete next[idx]
                              return next
                            }
                            return { ...prev, [idx]: nextVal }
                          })
                        }}
                      />
                    ) : (
                      <p>{u.text}</p>
                    )}
                    {edited && (
                      <p className="mt-1.5 text-xs text-muted">
                        Original: {u.text}
                      </p>
                    )}
                  </li>
                )
              })}
            </ul>
            {utterances.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <CopyButton text={transcript} disabled={!canExportTranscript} />
                <Button disabled={!canExportTranscript} onClick={() => download('transcripcion.txt', transcript)}>
                  <Download size={14} /> Descargar
                </Button>
                {complete && editedCount > 0 && (
                  <Button className="ml-auto text-xs" onClick={() => setEdits({})}>
                    <RotateCcw size={13} /> Restaurar todo ({editedCount})
                  </Button>
                )}
              </div>
            )}
          </Card>
        )}

        {events && (
          <Card title="Línea de tiempo">
            <ul className="max-h-96 divide-y divide-line overflow-auto border-y border-line bg-panel text-sm">
              {events.map((e, idx) => (
                <li key={`${e.time}-${idx}`} className="px-3 py-2">
                  <button
                    type="button"
                    onClick={() => seekTo(e.time)}
                    title="Saltar a este momento del audio"
                    className="mr-3 cursor-pointer font-mono text-xs text-muted hover:text-ink hover:underline"
                  >
                    {clockPrecise(e.time)}
                  </button>
                  {formatEventLabels(e.labels)}
                </li>
              ))}
            </ul>
            {events.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                <CopyButton text={soundsText} />
                <Button onClick={() => download('sonidos.txt', soundsText)}>
                  <Download size={14} /> Descargar
                </Button>
              </div>
            )}
          </Card>
        )}
        <Steps steps={[sample ? 'Usa el ejemplo, sube un audio o graba' : 'Sube un audio o graba', task === 'sounds' ? 'Pulsa «Detectar sonidos»' : 'Pulsa «Transcribir»', 'Toca un tiempo para escucharlo']} />
      </div>

      <div className="space-y-3">
        {!utterances && !events && (
          <Card title="Resultados">
            <p className="text-sm text-muted">{task === 'sounds' ? 'Aquí verás los sonidos principales.' : diarize ? 'Aquí verás cuántas personas hablan y podrás ponerles nombre.' : 'El texto aparecerá bajo el reproductor.'}</p>
          </Card>
        )}
        {diarize && utterances && found.length > 0 && (
          <Card title="Participantes">
            <Stat label="personas detectadas" value={<span className="inline-flex items-center gap-2"><Users size={20} /> {found.length}</span>} />
            <div className="mt-3 space-y-2">
              {found.map((i) => (
                <input key={i} aria-label={`Nombre de la persona ${i + 1}`} className={`${inputClass} w-full ${COLORS[i % COLORS.length]}`} placeholder={`Persona ${i + 1} (escribe su nombre)`} value={names[i] ?? ''} onChange={(e) => setNames({ ...names, [i]: e.target.value })} />
              ))}
            </div>
          </Card>
        )}
        {events && (
          <Card title="Sonidos principales">
            <ul className="space-y-1 text-sm text-muted">
              {topSounds.slice(0, 8).map(([label, n]) => <li key={label}>{label} — {((n / events.length) * 100).toFixed(0)}% del tiempo</li>)}
            </ul>
          </Card>
        )}
        {task === 'transcribe' && (
          <Card title="Ajustes">
            <div className="space-y-3">
              <Field label="Idioma">
                <select className={inputClass} value={language} disabled={!!status} onChange={(e) => setLanguage(e.target.value as WhisperLanguage)}>
                  {Object.entries({ auto: 'Automático', es: 'Español', en: 'Inglés', pt: 'Portugués', fr: 'Francés', de: 'Alemán', it: 'Italiano' }).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </Field>
              <Field label="Modelo">
                <select className={inputClass} value={size} disabled={!!status} onChange={(e) => setSize(e.target.value as WhisperSize)}>
                  <option value="whisperTiny">Whisper Tiny (41 MB)</option>
                  <option value="whisperBase">Whisper Base (77 MB)</option>
                </select>
              </Field>
              {diarize && (
                <Field label="Número de personas">
                  <select className={inputClass} value={speakers} disabled={!!status} onChange={(e) => setSpeakers(Number(e.target.value))}>
                    <option value={0}>Automático</option>
                    {[1, 2, 3, 4, 5, 6].map((n) => <option key={n}>{n}</option>)}
                  </select>
                </Field>
              )}
              <p className="text-xs text-muted">Todo se procesa en este equipo; el audio no se envía a ningún servidor.</p>
            </div>
          </Card>
        )}
      </div>
    </div>
  )
}
