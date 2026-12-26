import { AudioLines, Download, FileAudio, Mic, Sparkles, Square, Users } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { decodeAudio, loadSoundClassifier, loadTranscriber, type SoundEvent, type Utterance, type WhisperLanguage, type WhisperSize } from '../engines/audio'
import type { Sample } from '../tools/catalog'
import { Button, Card, download, errorText, Field, inputClass, Stat } from './common'
import { sampleUrl } from './samples'

const COLORS = ['text-cyan-300', 'text-lime-300', 'text-amber-300', 'text-pink-300', 'text-violet-300', 'text-rose-300']
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

export function AudioWorkspace({ task, diarize = false, sample }: { task: 'transcribe' | 'sounds'; diarize?: boolean; sample?: Sample }) {
  const [clip, setClip] = useState<{ url: string; name: string } | null>(null)
  const [language, setLanguage] = useState<WhisperLanguage>('auto')
  const [size, setSize] = useState<WhisperSize>('whisperTiny')
  const [speakers, setSpeakers] = useState(0)
  const [names, setNames] = useState<Record<number, string>>({})
  const [utterances, setUtterances] = useState<Utterance[] | null>(null)
  const [events, setEvents] = useState<SoundEvent[] | null>(null)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const recorder = useRef<MediaRecorder | null>(null)
  const [recording, setRecording] = useState(false)

  useEffect(() => () => {
    recorder.current?.stream.getTracks().forEach((t) => t.stop())
  }, [])

  function use(url: string, name: string) {
    setClip({ url, name })
    setUtterances(null)
    setEvents(null)
    setNames({})
    setError('')
  }

  async function toggleRecording() {
    if (recording) {
      recorder.current?.stop()
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const chunks: Blob[] = []
      const media = new MediaRecorder(stream)
      media.ondataavailable = (e) => chunks.push(e.data)
      media.onstop = () => {
        stream.getTracks().forEach((t) => t.stop())
        setRecording(false)
        use(URL.createObjectURL(new Blob(chunks, { type: media.mimeType })), 'Grabación')
      }
      media.start()
      recorder.current = media
      setRecording(true)
    } catch (e) {
      setError(`No se pudo abrir el micrófono: ${errorText(e)}`)
    }
  }

  async function run() {
    if (!clip) return
    setError('')
    setStatus('Cargando modelos (la primera vez se descargan)…')
    try {
      const audio = await decodeAudio(await (await fetch(clip.url)).arrayBuffer())
      if (task === 'sounds') {
        const classify = await loadSoundClassifier()
        setStatus('Analizando sonidos…')
        setEvents(await classify(audio))
      } else {
        const transcribe = await loadTranscriber(size, diarize)
        setStatus('Detectando voz…')
        const final = await transcribe(audio, language, speakers, (partial, done, total) => {
          setUtterances(partial)
          setStatus(`Transcribiendo fragmento ${done} de ${total}`)
        })
        setUtterances(final)
      }
    } catch (e) {
      console.error(e)
      setError(errorText(e))
    } finally {
      setStatus('')
    }
  }

  const speakerName = (i: number) => names[i] || `Persona ${i + 1}`
  const found = [...new Set(utterances?.map((u) => u.speaker))].sort()
  const transcript = (utterances ?? []).map((u) => `[${clock(u.start)}] ${diarize ? `${speakerName(u.speaker)}: ` : ''}${u.text}`).join('\n')
  const topSounds = [...(events ?? []).reduce((m, e) => m.set(e.labels[0].label, (m.get(e.labels[0].label) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1])

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {sample && (
            <Button onClick={() => void sampleUrl(sample).then((url) => use(url, 'Conversación de ejemplo (inglés)'))}>
              <Sparkles size={16} /> Ejemplo
            </Button>
          )}
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-slate-800/70 px-3.5 py-2 text-sm ring-1 ring-inset ring-slate-700 hover:bg-slate-700">
            <FileAudio size={16} /> Subir audio o video
            <input type="file" accept="audio/*,video/*" className="hidden" onChange={(e) => e.target.files?.[0] && use(URL.createObjectURL(e.target.files[0]), e.target.files[0].name)} />
          </label>
          <Button variant={recording ? 'active' : 'ghost'} onClick={toggleRecording}>
            {recording ? <Square size={16} /> : <Mic size={16} />} {recording ? 'Detener grabación' : 'Grabar'}
          </Button>
          <Button variant="primary" className="ml-auto" disabled={!clip || !!status} onClick={run}>
            <AudioLines size={16} /> {task === 'sounds' ? 'Detectar sonidos' : 'Transcribir'}
          </Button>
        </div>

        <Card title={clip?.name ?? 'Audio'}>
          {clip ? <audio controls src={clip.url} className="w-full" /> : <p className="text-sm text-slate-400">{sample ? 'Sube un archivo, graba con el micrófono o usa el ejemplo.' : 'Sube un archivo o graba con el micrófono.'}</p>}
          {status && <p className="mt-3 text-sm text-cyan-200">{status}</p>}
          {error && <p className="mt-3 rounded-xl bg-rose-500/15 p-3 text-sm text-rose-200">{error}</p>}
        </Card>

        {utterances && (
          <Card title="Transcripción">
            {utterances.length === 0 && !status && <p className="text-sm text-slate-500">No se detectó voz.</p>}
            <ul className="space-y-2">
              {utterances.map((u) => (
                <li key={u.start} className="text-sm text-slate-200">
                  <span className="mr-2 text-xs tabular-nums text-slate-500">{clock(u.start)}</span>
                  {diarize && <span className={`mr-2 font-semibold ${COLORS[u.speaker % COLORS.length]}`}>{speakerName(u.speaker)}:</span>}
                  {u.text}
                </li>
              ))}
            </ul>
            {utterances.length > 0 && (
              <Button className="mt-3" onClick={() => download('transcripcion.txt', transcript)}>
                <Download size={14} /> Descargar
              </Button>
            )}
          </Card>
        )}

        {events && (
          <Card title="Línea de tiempo">
            <ul className="max-h-96 space-y-1 overflow-auto text-sm text-slate-300">
              {events.map((e) => (
                <li key={e.time}>
                  <span className="mr-2 text-xs tabular-nums text-slate-500">{clock(e.time)}</span>
                  {e.labels.map((l) => `${l.label} ${(l.score * 100).toFixed(0)}%`).join(' · ')}
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>

      <div className="space-y-3">
        {diarize && utterances && found.length > 0 && (
          <Card title="Participantes">
            <Stat label="personas detectadas" value={<span className="inline-flex items-center gap-2"><Users size={20} /> {found.length}</span>} />
            <div className="mt-3 space-y-2">
              {found.map((i) => (
                <input key={i} className={`${inputClass} w-full ${COLORS[i % COLORS.length]}`} placeholder={`Persona ${i + 1} (escribe su nombre)`} value={names[i] ?? ''} onChange={(e) => setNames({ ...names, [i]: e.target.value })} />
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
                <select className={inputClass} value={language} onChange={(e) => setLanguage(e.target.value as WhisperLanguage)}>
                  {Object.entries({ auto: 'Automático', es: 'Español', en: 'Inglés', pt: 'Portugués', fr: 'Francés', de: 'Alemán', it: 'Italiano' }).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </Field>
              <Field label="Modelo">
                <select className={inputClass} value={size} onChange={(e) => setSize(e.target.value as WhisperSize)}>
                  <option value="whisperTiny">Whisper Tiny (41 MB)</option>
                  <option value="whisperBase">Whisper Base (77 MB)</option>
                </select>
              </Field>
              {diarize && (
                <Field label="Número de personas">
                  <select className={inputClass} value={speakers} onChange={(e) => setSpeakers(Number(e.target.value))}>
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
