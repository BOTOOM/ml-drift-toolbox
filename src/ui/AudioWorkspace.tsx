import { AudioLines, Download, FileAudio, Mic, Sparkles, Square, Users } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { decodeAudio, loadSoundClassifier, loadTranscriber, type SoundEvent, type Utterance, type WhisperLanguage, type WhisperSize } from '../engines/audio'
import type { AudioExample, Sample } from '../tools/catalog'
import { Button, Card, CopyButton, download, errorText, Field, fileLabelFocus, formatProgressText, inputClass, Stat, useDownloadProgress } from './common'
import { sampleUrl } from './samples'

const COLORS = ['text-cyan-300', 'text-lime-300', 'text-amber-300', 'text-pink-300', 'text-violet-300', 'text-rose-300']
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const clockPrecise = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`

function formatEventLabels(labels: SoundEvent['labels']) {
  const meaningful = labels.filter((l) => l.score >= 0.01)
  const list = meaningful.length ? meaningful : labels.slice(0, 1)
  return list.map((l) => `${l.label} ${(l.score * 100).toFixed(0)}%`).join(' · ')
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
  const [utterances, setUtterances] = useState<Utterance[] | null>(null)
  const [events, setEvents] = useState<SoundEvent[] | null>(null)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const recorder = useRef<MediaRecorder | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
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
    if (clipUrlRef.current) URL.revokeObjectURL(clipUrlRef.current)
    clipUrlRef.current = objectUrl ? url : null
    setClip({ url, name, description, objectUrl })
    setUtterances(null)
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

  function seekTo(seconds: number) {
    const el = audioRef.current
    if (!el) return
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
      setError(`No se pudo abrir el micrófono: ${errorText(e)}`)
    }
  }

  async function run() {
    if (!clip || recording) return
    const id = ++runId.current
    const active = () => runId.current === id
    setError('')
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
        if (active()) setUtterances(final)
      }
    } catch (e) {
      console.error(e)
      if (active()) setError(errorText(e))
    } finally {
      if (active()) setStatus('')
    }
  }

  const speakerName = (i: number) => names[i] || `Persona ${i + 1}`
  const found = [...new Set(utterances?.map((u) => u.speaker))].sort((a, b) => a - b)
  const transcript = (utterances ?? []).map((u) => `[${clock(u.start)}] ${diarize ? `${speakerName(u.speaker)}: ` : ''}${u.text}`).join('\n')
  const soundsText = (events ?? []).map((e) => `[${clockPrecise(e.time)}] ${formatEventLabels(e.labels)}`).join('\n')
  const topSounds = [...(events ?? []).reduce((m, e) => m.set(e.labels[0].label, (m.get(e.labels[0].label) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1])

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-3">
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
          <label className={`${fileLabelFocus} inline-flex items-center gap-2 rounded-xl bg-slate-800/70 px-3.5 py-2 text-sm ring-1 ring-inset ring-slate-700 ${status || recording ? 'cursor-not-allowed opacity-40' : 'cursor-pointer hover:bg-slate-700'}`}>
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
          <Button variant="primary" className="ml-auto" disabled={!clip || !!status || recording} onClick={run}>
            <AudioLines size={16} /> {task === 'sounds' ? 'Detectar sonidos' : 'Transcribir'}
          </Button>
        </div>

        <Card title={clip?.name ?? 'Audio'}>
          {clip ? (
            <>
              {clip.description && <p className="mb-2 text-xs text-slate-400">{clip.description}</p>}
              <audio ref={audioRef} controls src={clip.url} className="w-full" />
            </>
          ) : (
            <p className="text-sm text-slate-400">{list.length ? 'Elige un ejemplo de arriba, sube un archivo o graba con el micrófono.' : 'Sube un archivo o graba con el micrófono.'}</p>
          )}
          {status && (
            <p className="mt-3 text-sm text-cyan-200">
              {progress ? formatProgressText(progress) : status}
            </p>
          )}
          {error && <p className="mt-3 rounded-xl bg-rose-500/15 p-3 text-sm text-rose-200">{error}</p>}
        </Card>

        {utterances && (
          <Card title="Transcripción">
            {utterances.length === 0 && !status && <p className="text-sm text-slate-500">No se detectó voz.</p>}
            <ul className="space-y-2">
              {utterances.map((u, idx) => (
                <li key={`${u.start}-${idx}`} className="text-sm text-slate-200">
                  <button
                    type="button"
                    onClick={() => seekTo(u.start)}
                    title="Saltar a este momento del audio"
                    className="mr-2 cursor-pointer text-xs tabular-nums text-slate-500 hover:text-cyan-300"
                  >
                    {clock(u.start)}
                  </button>
                  {diarize && <span className={`mr-2 font-semibold ${COLORS[u.speaker % COLORS.length]}`}>{speakerName(u.speaker)}:</span>}
                  {u.text}
                </li>
              ))}
            </ul>
            {utterances.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                <CopyButton text={transcript} />
                <Button onClick={() => download('transcripcion.txt', transcript)}>
                  <Download size={14} /> Descargar
                </Button>
              </div>
            )}
          </Card>
        )}

        {events && (
          <Card title="Línea de tiempo">
            <ul className="max-h-96 space-y-1 overflow-auto text-sm text-slate-300">
              {events.map((e, idx) => (
                <li key={`${e.time}-${idx}`}>
                  <button
                    type="button"
                    onClick={() => seekTo(e.time)}
                    title="Saltar a este momento del audio"
                    className="mr-2 cursor-pointer text-xs tabular-nums text-slate-500 hover:text-cyan-300"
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
      </div>

      <div className="space-y-3">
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
            <ul className="space-y-1 text-sm text-slate-300">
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
              <p className="text-xs text-slate-500">Todo se procesa en este equipo; el audio no se envía a ningún servidor.</p>
            </div>
          </Card>
        )}
      </div>
    </div>
  )
}
