import { useState } from 'react'
import { initialInputs, planners, type PlannerId } from '../lib/planners'
import type { Tool } from '../tools/catalog'
import { ChatWorkspace } from './ChatWorkspace'
import { Button, Card, CopyButton, Field, inputClass, Stat } from './common'

type ChatTool = Extract<Tool, { kind: 'chat' }>

export function PlannerWorkspace({ id, tool }: { id: PlannerId; tool: ChatTool }) {
  const options = planners[id]
  const [planner, setPlanner] = useState(options[0])
  const [inputs, setInputs] = useState(() => initialInputs(planner))
  const [chatPlan, setChatPlan] = useState('')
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
              setInputs(initialInputs(option))
            }}>
            {option.title}
          </Button>
        ))}
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card title="Datos editables">
          <p className="mb-4 text-sm">{planner.hint}</p>
          <div className="space-y-2">
            {Object.entries(planner.fields).map(([key, field]) => (
              <Field key={key} label={field.label}>
                <input className={`${inputClass} w-32 max-w-1/2`} type={field.type} required
                  {...(field.type === 'number' && { min: field.min, max: field.max, step: field.step })}
                  value={inputs[key]} onChange={(event) => setInputs({ ...inputs, [key]: event.target.value })} />
              </Field>
            ))}
          </div>
          <Button className="mt-4" onClick={() => setInputs(initialInputs(planner))}>Restablecer ejemplo</Button>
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
        <p className="mb-3 text-sm">El chat usa WebGPU para ayudarte a redactar. Los resultados de arriba no dependen del chat.</p>
        {chatPlan && chatPlan !== summary && (
          <p className="mb-2 text-sm" role="status">El chat conserva los datos anteriores. Reinícialo para usar el nuevo plan.</p>
        )}
        {chatPlan !== summary && <Button disabled={!summary} onClick={() => setChatPlan(summary)}>
          {chatPlan ? 'Reiniciar chat con estos datos' : 'Abrir chat con estos datos'}
        </Button>}
        {chatPlan && <div className="mt-3">
          <ChatWorkspace key={chatPlan} starters={tool.starters}
            system={`${tool.system}\nNo recalcules ni cambies los resultados de este plan local:\n${chatPlan}`} />
        </div>}
      </Card>
    </div>
  )
}
