import { parse, type Align, type Block } from './blocks'
import { codeRows } from './code'
import { inline } from './inline'
import type { Places } from './links'
import { C, type Row, type Seg } from './palette'
import { chop, rowWidth, wrap } from './width'

const MIN_COLUMN = 4

// 把一段 markdown 排成一行行带颜色的文字，每行都不超过 width。
export function layout(text: string, width: number, places: Places): Row[] {
  return blockRows(parse(text), width, places)
}

const isAiry = (b: Block): boolean => b.kind === 'heading' || b.kind === 'code' || b.kind === 'table' || b.kind === 'rule'

// 块与块之间恒空一行；列表项里的短句和子列表紧挨着，除非原文自己空了行。
function blockRows(blocks: readonly Block[], width: number, places: Places, tight = false): Row[] {
  const rows: Row[] = []
  blocks.forEach((b, i) => {
    const prev = blocks[i - 1]
    if (prev && (!tight || b.gap || isAiry(b) || isAiry(prev))) rows.push([])
    rows.push(...drawBlock(b, width, places))
  })
  return rows
}

function drawBlock(b: Block, width: number, places: Places): Row[] {
  switch (b.kind) {
    case 'heading':
      return wrap(inline(b.text, places, { color: C.purple, bold: true, ...(b.depth === 1 ? { underline: true } : {}) }), width)
    case 'para':
      return wrap(inline(b.text, places), width)
    case 'code':
      return codeRows(b.lang, b.lines).flatMap(r => chop(r, width))
    case 'rule':
      return [[{ text: '─'.repeat(width), color: C.muted }]]
    case 'quote':
      return blockRows(b.blocks, Math.max(8, width - 2), places).map(r => [
        { text: '│ ', color: C.text },
        ...r.map(s => ({ ...s, color: s.color ?? C.yellow, italic: true })),
      ])
    case 'list': {
      const digits = String(b.start + b.items.length - 1).length
      return b.items.flatMap((item, i) => {
        const marker = b.ordered ? `${b.start + i}. `.padStart(digits + 2) : '- '
        const { blocks, box } = task(item.blocks)
        const inner = blockRows(blocks, Math.max(8, width - marker.length), places, true)
        const body = inner.length ? inner : [[]]
        const drawn = body.map((r, k): Row => {
          if (!k) return [{ text: marker + box, color: C.peach }, ...r]
          return r.length ? [{ text: ' '.repeat(marker.length) }, ...r] : r
        })
        return item.gap && i ? [[], ...drawn] : drawn
      })
    }
    case 'table':
      return tableRows(b, width, places)
  }
}

// `[ ]` 与 `[x]` 画成 [ ] 与 [x]：Windows 会把 ☑ 换成彩色表情并压住后面的字。
function task(blocks: Block[]): { blocks: Block[]; box: string } {
  const first = blocks[0]
  const m = first?.kind === 'para' ? /^\[([ xX])\] +/.exec(first.text) : null
  if (first?.kind !== 'para' || !m) return { blocks, box: '' }
  return { blocks: [{ ...first, text: first.text.slice(m[0].length) }, ...blocks.slice(1)], box: m[1] === ' ' ? '[ ] ' : '[x] ' }
}

function tableRows(t: Extract<Block, { kind: 'table' }>, width: number, places: Places): Row[] {
  const count = t.header.length
  const head = t.header.map(c => inline(c, places, { bold: true, color: C.purple }))
  const body = t.rows.map(r => t.header.map((_, i) => inline(r[i] ?? '', places)))
  const natural = (segs: Seg[]) => Math.max(0, ...wrap(segs, 100000).map(rowWidth))
  const sizes = t.header.map((_, i) => Math.max(1, ...[head, ...body].map(r => natural(r[i] ?? []))))
  const room = width - (count * 3 + 1)

  // 列太多、一格都放不下时，改成“表头：内容”的清单，不挤成竖条。
  if (room < count * MIN_COLUMN) {
    return body.flatMap((r, n) => [
      ...(n ? [[]] : []),
      ...r.flatMap((c, i) => wrap([...(head[i] ?? []), { text: '：' }, ...c], width)),
    ])
  }
  let total = sizes.reduce((a, b) => a + b, 0)
  while (total > room) {
    const widest = Math.max(...sizes)
    const at = sizes.indexOf(widest)
    const second = Math.max(MIN_COLUMN, ...sizes.filter(s => s < widest))
    const cut = Math.max(1, Math.min(total - room, widest - second))
    sizes[at] = widest - cut
    total -= cut
  }

  // 与 opencode 一样铺满整行，多出的宽度按内容长短分给各列。
  const spare = room - total
  const basis = [...sizes]
  sizes.forEach((s, i) => (sizes[i] = s + Math.floor((spare * (basis[i] ?? 0)) / Math.max(1, total))))
  for (let left = room - sizes.reduce((a, b) => a + b, 0), i = 0; left > 0; left--, i++) sizes[i % count] = (sizes[i % count] ?? 0) + 1

  const line = (left: string, mid: string, right: string): Row => [
    { text: left + sizes.map(s => '─'.repeat(s + 2)).join(mid) + right, color: C.border },
  ]
  const bar: Seg = { text: '│', color: C.border }
  const draw = (row: Seg[][]): Row[] => {
    const wrapped = row.map((c, i) => wrap(c, sizes[i] ?? 1))
    const height = Math.max(1, ...wrapped.map(w => w.length))
    return Array.from({ length: height }, (_, n) => [
      bar,
      ...wrapped.flatMap((w, i) => [...pad(w[n] ?? [], sizes[i] ?? 1, t.align[i] ?? 'left'), bar]),
    ])
  }
  const drawn = body.map(draw)
  return [
    line('┌', '┬', '┐'),
    ...draw(head),
    ...drawn.flatMap(r => [line('├', '┼', '┤'), ...r]),
    line('└', '┴', '┘'),
  ]
}

function pad(row: Row, size: number, align: Align): Row {
  const spare = Math.max(0, size - rowWidth(row))
  const left = align === 'right' ? spare : align === 'center' ? Math.floor(spare / 2) : 0
  return [{ text: ' '.repeat(left + 1) }, ...row, { text: ' '.repeat(spare - left + 1) }]
}

