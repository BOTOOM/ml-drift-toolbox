import type { ButtonHTMLAttributes, ReactNode } from 'react'

const styles = {
  primary: 'bg-cyan-400 text-slate-950 hover:bg-cyan-300 font-semibold',
  ghost: 'bg-slate-800/70 text-slate-200 hover:bg-slate-700 ring-1 ring-inset ring-slate-700',
  active: 'bg-cyan-400/15 text-cyan-200 ring-1 ring-inset ring-cyan-400/60',
}

export function Button({ variant = 'ghost', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof styles }) {
  return (
    <button
      type="button"
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-3.5 py-2 text-sm transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${styles[variant]} ${className}`}
      {...props}
    />
  )
}

export const Card = ({ title, children }: { title?: string; children: ReactNode }) => (
  <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
    {title && <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">{title}</h3>}
    {children}
  </section>
)

export const Stat = ({ label, value, alert }: { label: string; value: ReactNode; alert?: boolean }) => (
  <div className={`rounded-xl p-3 ${alert ? 'bg-rose-500/20 ring-1 ring-rose-400' : 'bg-slate-800/60'}`}>
    <div className="text-2xl font-bold tabular-nums text-slate-50">{value}</div>
    <div className="text-xs text-slate-400">{label}</div>
  </div>
)

export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="flex items-center justify-between gap-3 text-sm text-slate-300">
    <span>{label}</span>
    {children}
  </label>
)

export const inputClass = 'rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 outline-none focus:border-cyan-400'

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function download(name: string, content: string, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([content], { type: `${type};charset=utf-8` }))
  Object.assign(document.createElement('a'), { href: url, download: name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
