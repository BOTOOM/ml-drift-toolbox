import { useState } from 'react'
import { initialInputs, planners, type PlannerId } from '../lib/planners'
import type { Tool } from '../tools/catalog'
import { ChatWorkspace } from './ChatWorkspace'
import { Button, Card, CopyButton, Field, inputClass, Stat } from './common'

type ChatTool = Extract<Tool, { kind: 'chat' }>

function ScheduleReference({ schedule }: { schedule: [string, string][] }) {
  return (
    <aside aria-label="Horarios del plan local" className="shrink-0 border-b border-current/30 bg-current/5 p-3">
      <h4 className="text-xs font-semibold uppercase tracking-wide">Plan local · sin modelo</h4>
      <dl className="my-2 grid grid-cols-2 gap-x-2 gap-y-1 sm:grid-cols-4">
        {schedule.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs">{label}</dt>
            <dd className="font-mono text-sm font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs">El borrador del modelo puede confundir las horas. Usa las del plan local.</p>
    </aside>
  )
}

export function PlannerWorkspace({ id, tool }: { id: PlannerId; tool: ChatTool }) {
  const options = planners[id]
  const [planner, setPlanner] = useState(options[0])
  const [inputs, setInputs] = useState(() => initialInputs(planner))
  const [chat, setChat] = useState<'closed' | 'open' | 'expired'>('closed')
  function updatePlan(next: Record<string, string>) {
    setInputs(next)
    if (chat === 'open') setChat('expired')
  }
  const result = planner.calculate(inputs)
  const summary = 'error' in result ? '' : [
    planner.title,
    ...Object.entries(planner.fields).map(([key, field]) => `${field.label}: ${inputs[key]}`),
    `${result.label}: ${result.value}`,
    ...result.rows.map(([label, value]) => `${label}: ${value}`),
  ].join('\n')

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Ejemplos de cálculo">
        {options.map((option) => (
          <Button key={option.title} variant={planner === option ? 'active' : 'ghost'} aria-pressed={planner === option}
            onClick={() => {
              if (option === planner) return
              setPlanner(option)
              updatePlan(initialInputs(option))
            }}>
            {option.title}
          </Button>
        ))}
      </div>
      <div className="grid items-start gap-6 md:grid-cols-2">
        <Card title="Datos editables">
          <p className="mb-4 text-sm">{planner.hint}</p>
          <div className="space-y-2">
            {Object.entries(planner.fields).map(([key, field]) => (
              <Field key={key} label={field.label}>
                <input className={`${inputClass} w-32 max-w-1/2`} type={field.type} required
                  {...(field.type === 'number' && { min: field.min, max: field.max, step: field.step })}
                  value={inputs[key]} onChange={(event) => updatePlan({ ...inputs, [key]: event.target.value })} />
              </Field>
            ))}
          </div>
          <Button className="mt-4" onClick={() => updatePlan(initialInputs(planner))}>Restablecer ejemplo</Button>
        </Card>
        <Card title="Cálculo local · sin modelo">
          {'error' in result ? <p role="alert" className="text-sm">{result.error}</p> : (
            <>
              <div aria-live="polite" aria-atomic="true">
                <Stat label={result.label} value={result.value} />
                <dl className="my-3 divide-y divide-current/20 text-sm">
                  {result.rows.map(([label, value]) => (
                    <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2">
                      <dt>{label}</dt>
                      <dd className="font-mono font-medium tabular-nums">{value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <CopyButton text={summary} label="Copiar plan" />
            </>
          )}
        </Card>
      </div>
      <Card title="Asistente de texto opcional">
        <p className="mb-3 text-sm">El chat usa WebGPU para redactar. Si cambias el plan, se cerrará la conversación y se descartará el borrador.</p>
        {chat === 'expired' && (
          <p className="mb-2 text-sm" role="status">El plan cambió. Se cerró el chat anterior.</p>
        )}
        {chat !== 'open' && <Button disabled={!summary} onClick={() => setChat('open')}>
          {chat === 'expired' ? 'Abrir chat con el plan actualizado' : 'Abrir chat con estos datos'}
        </Button>}
        {chat === 'open' && !('error' in result) && <div className="mt-3">
          <ChatWorkspace key={summary} starters={tool.starters}
            draftReference={result.schedule && <ScheduleReference schedule={result.schedule} />}
            system={`${tool.system}\nNo recalcules ni cambies los resultados de este plan local:\n${summary}`} />
        </div>}
      </Card>
    </div>
  )
}
