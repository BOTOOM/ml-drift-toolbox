import type { ReactNode } from 'react'

export type InlineToken =
  | { kind: 'text'; text: string }
  | { kind: 'bold'; text: string }
  | { kind: 'italic'; text: string }
  | { kind: 'code'; text: string }

export type TextBlock =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  | { kind: 'paragraph'; lines: string[] }
  | { kind: 'ul'; items: string[] }
  | { kind: 'ol'; items: string[] }
  | { kind: 'table'; headers: string[]; rows: string[][] }
  | { kind: 'code'; text: string }

const INLINE_RE = /(`[^`\n]+`|\*\*[^*\n]+?\*\*|__[^_\n]+?__|(?<!\*)\*[^*\n]+?\*(?!\*))/g

export function parseInline(text: string): InlineToken[] {
  const tokens: InlineToken[] = []
  let last = 0
  for (const match of text.matchAll(INLINE_RE)) {
    const idx = match.index ?? 0
    if (idx > last) tokens.push({ kind: 'text', text: text.slice(last, idx) })
    const raw = match[0]
    if (raw.startsWith('`') && raw.endsWith('`')) {
      tokens.push({ kind: 'code', text: raw.slice(1, -1) })
    } else if ((raw.startsWith('**') && raw.endsWith('**')) || (raw.startsWith('__') && raw.endsWith('__'))) {
      tokens.push({ kind: 'bold', text: raw.slice(2, -2) })
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      tokens.push({ kind: 'italic', text: raw.slice(1, -1) })
    } else {
      tokens.push({ kind: 'text', text: raw })
    }
    last = idx + raw.length
  }
  if (last < text.length) tokens.push({ kind: 'text', text: text.slice(last) })
  return tokens
}

function splitTableRow(line: string): string[] {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim())
}

function isTableSeparator(line: string): boolean {
  const cells = splitTableRow(line)
  return cells.length >= 2 && cells.every((c) => /^:?-{3,}:?$/.test(c))
}

export function parseBlocks(source: string): TextBlock[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  const blocks: TextBlock[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()
    if (!trimmed) {
      i++
      continue
    }

    if (trimmed.startsWith('```')) {
      const codeLines: string[] = []
      i++
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i])
        i++
      }
      if (i < lines.length) i++
      blocks.push({ kind: 'code', text: codeLines.join('\n') })
      continue
    }

    const heading = trimmed.match(/^(#{1,3})\s+(.+)$/)
    if (heading) {
      blocks.push({ kind: 'heading', level: heading[1].length as 1 | 2 | 3, text: heading[2].trim() })
      i++
      continue
    }

    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(trimmed)
      i += 2
      const rows: string[][] = []
      while (i < lines.length && lines[i].trim().includes('|') && !isTableSeparator(lines[i])) {
        rows.push(splitTableRow(lines[i]))
        i++
      }
      blocks.push({ kind: 'table', headers, rows })
      continue
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''))
        i++
      }
      blocks.push({ kind: 'ul', items })
      continue
    }

    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ''))
        i++
      }
      blocks.push({ kind: 'ol', items })
      continue
    }

    const para: string[] = []
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith('```') &&
      !/^#{1,3}\s+/.test(lines[i].trim()) &&
      !/^[-*•]\s+/.test(lines[i].trim()) &&
      !/^\d+[.)]\s+/.test(lines[i].trim()) &&
      !(lines[i].trim().includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      para.push(lines[i])
      i++
    }
    if (para.length) blocks.push({ kind: 'paragraph', lines: para })
  }

  return blocks
}

function renderInline(text: string): ReactNode[] {
  return parseInline(text).map((token, idx) => {
    if (token.kind === 'bold') return <strong key={idx} className="font-semibold text-slate-50">{token.text}</strong>
    if (token.kind === 'italic') return <em key={idx} className="italic text-slate-100">{token.text}</em>
    if (token.kind === 'code') {
      return (
        <code key={idx} className="rounded bg-slate-900/80 px-1.5 py-0.5 font-mono text-[12px] text-cyan-200">
          {token.text}
        </code>
      )
    }
    return token.text
  })
}

/**
 * Renders plain LLM text with readable Markdown typography using React text
 * nodes only — never executes HTML and never loads remote resources.
 */
export function FormattedText({ text }: { text: string }) {
  const blocks = parseBlocks(text)
  if (!blocks.length) return null
  return (
    <div className="space-y-2 leading-relaxed">
      {blocks.map((block, idx) => {
        if (block.kind === 'heading') {
          const cls = block.level === 1 ? 'text-[15px] font-semibold text-slate-50' : 'text-[14px] font-semibold text-slate-100'
          return <p key={idx} className={cls}>{renderInline(block.text)}</p>
        }
        if (block.kind === 'code') {
          return (
            <pre key={idx} className="overflow-x-auto rounded-lg border border-slate-700 bg-slate-950/90 px-3 py-2 font-mono text-[12px] text-slate-100">
              <code>{block.text}</code>
            </pre>
          )
        }
        if (block.kind === 'ul') {
          return (
            <ul key={idx} className="list-disc space-y-1 pl-5">
              {block.items.map((item, j) => <li key={j}>{renderInline(item)}</li>)}
            </ul>
          )
        }
        if (block.kind === 'ol') {
          return (
            <ol key={idx} className="list-decimal space-y-1 pl-5">
              {block.items.map((item, j) => <li key={j}>{renderInline(item)}</li>)}
            </ol>
          )
        }
        if (block.kind === 'table') {
          return (
            <div key={idx} className="overflow-x-auto rounded-lg border border-slate-700 bg-slate-900/70">
              <table className="w-full border-collapse text-left text-[12px]">
                <thead className="bg-slate-900 text-slate-300">
                  <tr>
                    {block.headers.map((h, j) => (
                      <th key={j} className="border-b border-slate-700 px-2.5 py-1.5 font-medium">
                        {renderInline(h)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {block.rows.map((row, r) => (
                    <tr key={r}>
                      {block.headers.map((_, c) => (
                        <td key={c} className="px-2.5 py-1.5 align-top text-slate-200">
                          {renderInline(row[c] ?? '')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
        return (
          <p key={idx} className="whitespace-pre-wrap">
            {block.lines.map((line, j) => (
              <span key={j}>
                {j > 0 && <br />}
                {renderInline(line)}
              </span>
            ))}
          </p>
        )
      })}
    </div>
  )
}
