'use client'

import { Fragment, useMemo } from 'react'
import { parseMarkdown, type Inline } from '@/src/lib/ai-assistant/markdown'

function InlineText({ parts }: { parts: Inline[] }) {
  return <>{parts.map((part, i) => part.bold ? <strong key={i} className="font-semibold">{part.text}</strong>
    : part.italic ? <em key={i}>{part.text}</em>
      : part.code ? <code key={i} className="rounded bg-slate-100 px-1 py-0.5 text-[0.85em] dark:bg-slate-800">{part.text}</code>
        : <Fragment key={i}>{part.text}</Fragment>)}</>
}

/** Respuesta del asistente: Markdown mínimo renderizado como texto, nunca como HTML. */
export function AssistantAnswer({ text }: { text: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text])
  return <div className="space-y-3 text-sm leading-relaxed">
    {blocks.map((block, i) => {
      if (block.type === 'heading') return <p key={i} className="font-semibold text-slate-900 dark:text-white"><InlineText parts={block.content} /></p>
      if (block.type === 'paragraph') return <p key={i}><InlineText parts={block.content} /></p>
      if (block.type === 'list') {
        const List = block.ordered ? 'ol' : 'ul'
        return <List key={i} className={`space-y-1 pl-5 ${block.ordered ? 'list-decimal' : 'list-disc'}`}>
          {block.items.map((item, j) => <li key={j}><InlineText parts={item} /></li>)}
        </List>
      }
      return <div key={i} className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
            <tr>{block.header.map((cell, j) => <th key={j} scope="col" className="whitespace-nowrap px-3 py-2 font-semibold"><InlineText parts={cell} /></th>)}</tr>
          </thead>
          <tbody>{block.rows.map((row, j) => <tr key={j} className="border-t border-slate-100 dark:border-slate-800">
            {row.map((cell, k) => <td key={k} className="px-3 py-2 align-top"><InlineText parts={cell} /></td>)}
          </tr>)}</tbody>
        </table>
      </div>
    })}
  </div>
}
