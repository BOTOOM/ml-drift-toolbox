import { Check, Copy } from 'lucide-react'
import { useState, useSyncExternalStore, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { subscribe, telemetry } from '../engines/runtime'

const styles = {
  primary: 'border-signal bg-signal text-ink font-semibold hover:bg-[#ff7440]',
  ghost: 'border-line bg-panel text-ink hover:border-ink',
  active: 'border-ink bg-ink text-panel',
}

export const buttonClass = 'inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-sm border px-3.5 py-2 text-sm transition-colors active:translate-y-px disabled:cursor-not-allowed disabled:opacity-40'

export function Button({ variant = 'ghost', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof styles }) {
  return <button type="button" className={`${buttonClass} ${styles[variant]} ${className}`} {...props} />
}

export const fileButtonClass = `${buttonClass} ${styles.ghost}`

export function CopyButton({ text, label = 'Copiar', className = '', disabled = false }: { text: string; label?: string; className?: string; disabled?: boolean }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // Clipboard may be blocked in non-secure contexts.
    }
  }
  return (
    <Button className={className} disabled={disabled} onClick={() => void copy()}>
      {copied ? <Check size={14} className="text-signal-ink" /> : <Copy size={14} />}
      {copied ? 'Copiado' : label}
    </Button>
  )
}

export function useDownloadProgress() {
  useSyncExternalStore(subscribe, () => telemetry.version)
  return telemetry.progress
}

export function formatProgressText(progress: { label: string; loaded: number; total: number }): string {
  const fmt = (b: number) => {
    const mb = b / 1e6
    return mb < 10 ? mb.toFixed(1) : mb.toFixed(0)
  }
  if (progress.total > 0) {
    const pct = Math.min(100, Math.round((progress.loaded / progress.total) * 100))
    return `Descargando ${progress.label} · ${fmt(progress.loaded)} / ${fmt(progress.total)} MB (${pct}%)`
  }
  return `Descargando ${progress.label} · ${fmt(progress.loaded)} MB`
}

export const Card = ({ title, children }: { title?: string; children: ReactNode }) => (
  <section className="border-t border-ink pt-3 pb-2">
    {title && <h3 className="label mb-3 break-words">{title}</h3>}
    {children}
  </section>
)

export const Stat = ({ label, value, alert }: { label: string; value: ReactNode; alert?: boolean }) => (
  <div className={`min-w-0 border p-3 ${alert ? 'border-danger bg-danger text-white' : 'border-line bg-panel'}`}>
    <div className="font-mono text-3xl leading-none font-medium break-words tabular-nums">{value}</div>
    <div className={`label mt-2 ${alert ? 'text-white!' : ''}`}>{label}</div>
  </div>
)

export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="flex items-center justify-between gap-3 text-sm">
    <span>{label}</span>
    {children}
  </label>
)

export const inputClass = 'rounded-sm border border-line bg-panel px-2.5 py-1.5 text-sm text-ink placeholder:text-muted focus:border-ink'

export const fileLabelFocus = 'relative focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink'

export const ProgressBar = ({ percent, label }: { percent: number | null; label: string }) => (
  <div role="progressbar" aria-label={label} aria-valuenow={percent === null ? undefined : Math.round(percent)} className="h-1 w-full bg-line">
    <div className="h-full bg-signal transition-all" style={{ width: `${percent ?? 30}%` }} />
  </div>
)

export const Steps = ({ steps }: { steps: string[] }) => (
  <details className="border-y border-line text-sm">
    <summary className="label cursor-pointer py-3">Cómo usarlo</summary>
    <ol className="flex flex-col gap-x-6 gap-y-1 pb-2.5 sm:flex-row sm:flex-wrap">
      {steps.map((step, i) => (
        <li key={step} className="flex items-baseline gap-2">
          <span className="font-mono text-xs text-signal-ink">{i + 1}</span>
          {step}
        </li>
      ))}
    </ol>
  </details>
)

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function download(name: string, content: string, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([content], { type: `${type};charset=utf-8` }))
  Object.assign(document.createElement('a'), { href: url, download: name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
