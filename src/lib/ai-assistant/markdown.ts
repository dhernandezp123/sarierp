// AI-01: Markdown mínimo para respuestas del asistente. Produce una estructura que React renderiza como
// texto (sin HTML crudo): párrafos, títulos, viñetas, listas numeradas, tablas simples, **negrita** y _cursiva_.
export type Inline = { text: string; bold?: boolean; italic?: boolean; code?: boolean }
export type MdBlock =
  | { type: 'heading'; content: Inline[] }
  | { type: 'paragraph'; content: Inline[] }
  | { type: 'list'; ordered: boolean; items: Inline[][] }
  | { type: 'table'; header: Inline[][]; rows: Inline[][][] }

export function parseInline(text: string): Inline[] {
  const out: Inline[] = []
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|(?<![\w*])_[^_]+_(?![\w]))/g
  let last = 0
  for (const match of text.matchAll(pattern)) {
    if (match.index! > last) out.push({ text: text.slice(last, match.index) })
    const token = match[0]
    if (token.startsWith('**')) out.push({ text: token.slice(2, -2), bold: true })
    else if (token.startsWith('`')) out.push({ text: token.slice(1, -1), code: true })
    else out.push({ text: token.slice(1, -1), italic: true })
    last = match.index! + token.length
  }
  if (last < text.length) out.push({ text: text.slice(last) })
  return out
}

const cells = (line: string) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => parseInline(cell.trim()))
const isSeparator = (line: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line)

export function parseMarkdown(source: string): MdBlock[] {
  const lines = source.replace(/\r\n/g, '\n').split('\n')
  const blocks: MdBlock[] = []
  let paragraph: string[] = []
  const flush = () => { if (paragraph.length) { blocks.push({ type: 'paragraph', content: parseInline(paragraph.join(' ')) }); paragraph = [] } }
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (!line.trim()) { flush(); continue }
    const heading = /^#{1,4}\s+(.*)$/.exec(line)
    if (heading) { flush(); blocks.push({ type: 'heading', content: parseInline(heading[1]) }); continue }
    if (line.includes('|') && i + 1 < lines.length && isSeparator(lines[i + 1])) {
      flush()
      const header = cells(line)
      const rows: Inline[][][] = []
      i += 2
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) { rows.push(cells(lines[i])); i += 1 }
      i -= 1
      blocks.push({ type: 'table', header, rows })
      continue
    }
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line)
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line)
    if (bullet || numbered) {
      flush()
      const ordered = Boolean(numbered)
      const previous = blocks[blocks.length - 1]
      const item = parseInline((bullet ?? numbered)![1])
      if (previous?.type === 'list' && previous.ordered === ordered) previous.items.push(item)
      else blocks.push({ type: 'list', ordered, items: [item] })
      continue
    }
    paragraph.push(line.trim())
  }
  flush()
  return blocks
}
