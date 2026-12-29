import { useState } from 'react'
import { Download, Plus, Trash2 } from 'lucide-react'
import { blankMaterial, materialCsv, materialError, materials, materialText, type EducationId, type Material } from '../lib/education'
import type { Tool } from '../tools/catalog'
import { ChatWorkspace } from './ChatWorkspace'
import { Button, Card, CopyButton, download, inputClass } from './common'

function Practice({ rows }: { rows: string[][] }) {
  const [index, setIndex] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [question, answer] = rows[index]
  function move(next: number) {
    setIndex(next)
    setRevealed(false)
  }
  return (
    <div className="space-y-4 py-3 text-center">
      <div aria-live="polite" className="space-y-4 whitespace-pre-wrap break-words">
        <p className="text-sm">Tarjeta {index + 1} de {rows.length}</p>
        <p className="text-xl font-semibold">{question}</p>
        {revealed && <p className="text-lg">{answer}</p>}
      </div>
      <Button variant="primary" aria-expanded={revealed} onClick={() => setRevealed(!revealed)}>
        {revealed ? 'Ocultar respuesta' : 'Mostrar respuesta'}
      </Button>
      <div className="flex flex-wrap justify-center gap-2">
        <Button disabled={!index} onClick={() => move(index - 1)}>Anterior</Button>
        <Button onClick={() => move((index + 1) % rows.length)}>
          {index === rows.length - 1 ? 'Volver al inicio' : 'Siguiente'}
        </Button>
      </div>
    </div>
  )
}

function RubricPreview({ material }: { material: Material }) {
  return (
    <div className="space-y-5 break-words">
      {material.rows.map(([criterion, ...descriptors], i) => (
        <section key={i} className="border-t border-current/20 pt-3">
          <h4 className="mb-2 font-semibold">{i + 1}. {criterion}</h4>
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {descriptors.map((text, j) => (
              <div key={j} className="min-w-0">
                <dt className="text-sm font-semibold">{material.columns[j + 1]}</dt>
                <dd className="whitespace-pre-wrap text-sm">{text}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  )
}

function MaterialEditor({ rubric, material, onChange }: {
  rubric: boolean
  material: Material
  onChange: (next: Material) => void
}) {
  const { columns, rows } = material
  const item = rubric ? 'Criterio' : 'Tarjeta'
  const input = `${inputClass} mt-1 block w-full min-w-0`
  function editCell(i: number, j: number, text: string) {
    onChange({ ...material, rows: rows.with(i, rows[i].with(j, text)) })
  }
  function removeColumn(index: number) {
    const omit = (row: string[]) => row.filter((_, i) => i !== index)
    onChange({ ...material, columns: omit(columns), rows: rows.map(omit) })
  }
  return (
    <div className="space-y-4 text-sm">
      <label className="block">Título
        <input className={input} value={material.title} onChange={(e) => onChange({ ...material, title: e.target.value })} />
      </label>
      {rubric && (
        <fieldset className="min-w-0 space-y-2">
          <legend className="font-semibold">Niveles de logro</legend>
          <p>Describe lo que hace el estudiante, de menor a mayor dominio.</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {columns.slice(1).map((level, i) => (
              <div key={i} className="flex min-w-0 items-end gap-1">
                <label className="min-w-0 flex-1">Nivel {i + 1}
                  <input className={input} value={level} onChange={(e) => onChange({ ...material, columns: columns.with(i + 1, e.target.value) })} />
                </label>
                <Button aria-label={`Eliminar nivel ${i + 1}`} disabled={columns.length <= 3}
                  onClick={() => {
                    if (window.confirm('¿Eliminar este nivel y sus descriptores de todos los criterios?')) removeColumn(i + 1)
                  }}><Trash2 size={15} /></Button>
              </div>
            ))}
          </div>
          <Button onClick={() => onChange({ ...material, columns: [...columns, ''], rows: rows.map((row) => [...row, '']) })}>
            <Plus size={15} /> Añadir nivel
          </Button>
        </fieldset>
      )}
      {rows.map((row, i) => (
        <fieldset key={i} className="min-w-0 border-t border-current/20 pt-3">
          <legend className="sr-only">{item} {i + 1}</legend>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">{item} {i + 1}</span>
            <Button aria-label={`Eliminar ${item.toLowerCase()} ${i + 1}`} disabled={rows.length === 1}
              onClick={() => {
                if (window.confirm(`¿Eliminar ${item.toLowerCase()} ${i + 1}?`)) onChange({ ...material, rows: rows.filter((_, j) => j !== i) })
              }}><Trash2 size={15} /> Eliminar</Button>
          </div>
          <div className={rubric ? 'grid gap-3 sm:grid-cols-2 lg:grid-cols-3' : 'grid gap-3 sm:grid-cols-2'}>
            {row.map((text, j) => (
              <label key={j} className={rubric && !j ? 'col-span-full min-w-0' : 'min-w-0 break-words'}>
                {columns[j] || `Nivel ${j}`}
                {rubric && !j
                  ? <input className={input} value={text} onChange={(e) => editCell(i, j, e.target.value)} />
                  : <textarea className={input} rows={rubric ? 4 : 3} value={text} onChange={(e) => editCell(i, j, e.target.value)} />}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <Button onClick={() => onChange({ ...material, rows: [...rows, columns.map(() => '')] })}>
        <Plus size={15} /> {rubric ? 'Añadir criterio' : 'Añadir tarjeta'}
      </Button>
    </div>
  )
}

export function EducationWorkspace({ id, tool }: { id: EducationId; tool: Extract<Tool, { kind: 'chat' }> }) {
  const rubric = id === 'rubrica'
  const examples = materials[id]
  const [material, setMaterial] = useState(examples[0])
  const [dirty, setDirty] = useState(false)
  const [preview, setPreview] = useState(false)
  const [chat, setChat] = useState(false)
  const error = materialError(id, material)
  const filename = rubric ? 'rubrica' : 'tarjetas'
  const count = material.rows.length
  function load(next: Material) {
    if (dirty && !window.confirm('Se reemplazarán tus cambios. ¿Continuar sin exportarlos?')) return
    setMaterial(next)
    setDirty(false)
    setPreview(false)
  }
  return (
    <div className="min-w-0 space-y-6">
      <Card title="Editor manual · sin modelo">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Button onClick={() => load(blankMaterial(id))}><Plus size={15} /> Crear en blanco</Button>
          <select className={`${inputClass} min-h-10 min-w-0 max-w-full`} aria-label="Cargar ejemplo" value=""
            onChange={(e) => load(examples[Number(e.target.value)])}>
            <option disabled value="">Cargar ejemplo</option>
            {examples.map((example, i) => <option key={i} value={i}>{example.title}</option>)}
          </select>
        </div>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm" role="status">{rubric
            ? `${count} ${count === 1 ? 'criterio' : 'criterios'} · ${material.columns.length - 1} niveles`
            : `${count} ${count === 1 ? 'tarjeta' : 'tarjetas'}`}</p>
          <Button variant="primary" disabled={!!error} onClick={() => setPreview(!preview)}>
            {preview ? 'Volver a editar' : rubric ? 'Vista previa' : 'Practicar'}
          </Button>
        </div>
        {preview ? (
          <>
            <h3 className="mb-3 break-words text-lg font-semibold">{material.title}</h3>
            {rubric ? <RubricPreview material={material} /> : <Practice rows={material.rows} />}
          </>
        ) : (
          <MaterialEditor material={material} rubric={rubric} onChange={(next) => { setMaterial(next); setDirty(true) }} />
        )}
        <div className="mt-5 space-y-3 border-t border-current/20 pt-3">
          <p className="text-sm" role="status">{error || 'Exporta tu material antes de salir. Los cambios solo duran mientras esta herramienta esté abierta.'}</p>
          <div className="flex flex-wrap gap-2">
            <Button disabled={!!error} onClick={() => download(filename + '.txt', materialText(material))}>
              <Download size={15} /> Descargar TXT
            </Button>
            <Button disabled={!!error} onClick={() => download(filename + '.csv', materialCsv(material), 'text/csv')}>
              <Download size={15} /> Descargar CSV
            </Button>
            {!error && <CopyButton text={materialText(material)} />}
          </div>
        </div>
      </Card>
      <Card title="Chat opcional · requiere WebGPU">
        <p className="mb-3 text-sm">El chat no lee ni modifica el editor. Pega el contenido que quieras revisar y comprueba las sugerencias antes de usarlas.</p>
        <Button aria-expanded={chat} onClick={() => setChat(!chat)}>{chat ? 'Cerrar chat' : 'Abrir chat opcional'}</Button>
        {chat && <div className="mt-3"><ChatWorkspace system={tool.system} starters={tool.starters} /></div>}
      </Card>
    </div>
  )
}
