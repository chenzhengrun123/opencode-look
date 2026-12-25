export type Align = 'left' | 'center' | 'right'
export type Block = { gap: boolean } & (
  | { kind: 'heading'; depth: number; text: string }
  | { kind: 'para'; text: string }
  | { kind: 'code'; lang: string; lines: string[] }
  | { kind: 'quote'; blocks: Block[] }
  | { kind: 'list'; ordered: boolean; start: number; items: { gap: boolean; blocks: Block[] }[] }
  | { kind: 'table'; align: Align[]; header: string[]; rows: string[][] }
  | { kind: 'rule' }
)

const FENCE = /^( {0,3})(`{3,}|~{3,})\s*([^\s`]*)[^`]*$/
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/
const RULE = /^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/
const QUOTE = /^ {0,3}>/
const ITEM = /^( *)([-*+•]|\d{1,9}[.)])(?:( +)(.*))?$/
const DIVIDER = /^ {0,3}\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/
const MAX_DEPTH = 12

const indentOf = (line: string): number => line.length - line.trimStart().length
const isBlank = (line: string): boolean => !line.trim()

// 按未转义、且不在行内代码里的竖线切分单元格。
export function cells(line: string): string[] {
  const src = line.trim().replace(/^\|/, '')
  const out: string[] = []
  let cur = ''
  let ticks = 0
  for (let i = 0; i < src.length; i++) {
    const ch = src.charAt(i)
    if (ch === '\\' && src.charAt(i + 1) === '|') {
      cur += '|'
      i++
    } else if (ch === '`') {
      let run = 1
      while (src.charAt(i + run) === '`') run++
      if (!ticks) ticks = src.indexOf('`'.repeat(run), i + run) >= 0 ? run : 0
      else if (ticks === run) ticks = 0
      cur += '`'.repeat(run)
      i += run - 1
    } else if (ch === '|' && !ticks) {
      out.push(cur.trim())
      cur = ''
    } else cur += ch
  }
  if (cur.trim() || !src.endsWith('|')) out.push(cur.trim())
  return out
}

const isTable = (line: string | undefined, next: string | undefined): boolean =>
  !!line && !!next && line.includes('|') && next.includes('-') && DIVIDER.test(next) && cells(line).length === cells(next).length &&
  (next.includes('|') || cells(line).length === 1)

const interrupts = (line: string): boolean => {
  const item = ITEM.exec(line)
  return (
    FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line) ||
    (!!item && /^(?:[-*+•]|1[.)])$/.test(item[2] ?? '') && !!item[4]?.trim())
  )
}

export function parse(text: string): Block[] {
  return parseLines(text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n'), 0)
}

function parseLines(lines: readonly string[], depth: number): Block[] {
  const out: Block[] = []
  let gap = false
  let i = 0
  const add = (b: Block) => {
    out.push(b)
    gap = false
  }
  while (i < lines.length) {
    const line = lines[i] ?? ''
    if (isBlank(line)) {
      gap = true
      i++
      continue
    }
    const fence = FENCE.exec(line)
    if (fence) {
      const [, lead = '', mark = '```', info = ''] = fence
      const close = new RegExp(`^ {0,3}${mark.charAt(0)}{${mark.length},}\\s*$`)
      const body: string[] = []
      for (i++; i < lines.length && !close.test(lines[i] ?? ''); i++) {
        const l = lines[i] ?? ''
        body.push(l.slice(Math.min(lead.length, indentOf(l))))
      }
      i++
      add({ kind: 'code', gap, lang: info.toLowerCase(), lines: body })
      continue
    }
    const heading = HEADING.exec(line)
    if (heading) {
      add({ kind: 'heading', gap, depth: (heading[1] ?? '#').length, text: heading[2] ?? '' })
      i++
      continue
    }
    if (RULE.test(line)) {
      add({ kind: 'rule', gap })
      i++
      continue
    }
    if (QUOTE.test(line)) {
      const body: string[] = []
      for (; i < lines.length; i++) {
        const l = lines[i] ?? ''
        if (QUOTE.test(l)) body.push(l.replace(/^ {0,3}> ?/, ''))
        else if (!isBlank(l) && !interrupts(l) && !isBlank(body.at(-1) ?? '')) body.push(l)
        else break
      }
      add({ kind: 'quote', gap, blocks: depth < MAX_DEPTH ? parseLines(body, depth + 1) : [{ kind: 'para', gap: false, text: body.join('\n') }] })
      continue
    }
    const next = lines[i + 1]
    if (next !== undefined && isTable(line, next)) {
      const align = cells(next).map((c): Align => (/^:.*:$/.test(c) ? 'center' : c.endsWith(':') ? 'right' : 'left'))
      const rows: string[][] = []
      for (i += 2; i < lines.length && !isBlank(lines[i] ?? '') && (lines[i] ?? '').includes('|'); i++) rows.push(cells(lines[i] ?? ''))
      add({ kind: 'table', gap, align, header: cells(line), rows })
      continue
    }
    if (ITEM.test(line) && depth < MAX_DEPTH) {
      const list = parseList(lines, i, depth)
      add({ ...list.block, gap })
      i = list.end
      // 列表末尾的空行属于下一段的段距。
      gap = isBlank(lines[i - 1] ?? 'x')
      continue
    }
    const para = [line.trim()]
    let setext = 0
    for (i++; i < lines.length; i++) {
      const l = lines[i] ?? ''
      if (/^ {0,3}=+\s*$/.test(l) || /^ {0,3}-{2,}\s*$/.test(l)) {
        setext = l.includes('=') ? 1 : 2
        i++
        break
      }
      if (isBlank(l) || interrupts(l) || isTable(l, lines[i + 1])) break
      para.push(l.trim())
    }
    add(setext ? { kind: 'heading', gap, depth: setext, text: para.join(' ') } : { kind: 'para', gap, text: para.join('\n') })
  }
  return out
}

function parseList(lines: readonly string[], from: number, depth: number): { block: Block; end: number } {
  const first = ITEM.exec(lines[from] ?? '')
  const base = first?.[1]?.length ?? 0
  const ordered = /\d/.test(first?.[2] ?? '')
  const items: { gap: boolean; blocks: Block[] }[] = []
  let i = from
  let gap = false
  while (i < lines.length) {
    const m = ITEM.exec(lines[i] ?? '')
    if (!m || RULE.test(lines[i] ?? '') || /\d/.test(m[2] ?? '') !== ordered) break
    const lead = m[1]?.length ?? 0
    if (lead >= base + 2 || lead < base - 1) break
    const pad = m[3]?.length ?? 1
    const content = lead + (m[2]?.length ?? 1) + (pad > 4 ? 1 : pad)
    const body = [m[4] ?? '']
    let fence: RegExp | undefined
    const track = (l: string) => {
      if (fence) {
        if (fence.test(l)) fence = undefined
      } else {
        const open = FENCE.exec(l)?.[2]
        if (open) fence = new RegExp(`^ {0,3}${open.charAt(0)}{${open.length},}\\s*$`)
      }
    }
    track(body[0] ?? '')
    let blank = false
    for (i++; i < lines.length; i++) {
      const l = lines[i] ?? ''
      if (isBlank(l)) {
        body.push('')
        blank = true
        continue
      }
      const indent = indentOf(l)
      // 模型常只缩进两格写子项，这里比标准更宽松。
      const inside = indent >= Math.min(content, lead + 2)
      const lazy = !blank && !interrupts(l) && !ITEM.test(l) && !fence
      if (!inside && !lazy) break
      const inner = l.slice(Math.min(indent, content))
      body.push(inner)
      track(inner)
      blank = false
    }
    const trailing = blank
    while (body.length > 1 && isBlank(body.at(-1) ?? '')) body.pop()
    items.push({ gap, blocks: parseLines(body, depth + 1) })
    gap = trailing
  }
  const start = parseInt(first?.[2] ?? '1', 10)
  return { block: { kind: 'list', gap: false, ordered, start: Number.isNaN(start) ? 1 : start, items }, end: i }
}
