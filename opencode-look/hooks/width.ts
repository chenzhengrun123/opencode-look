import type { Row, Seg, Style } from './palette'

const WIDE: readonly (readonly [number, number])[] = [
  [0x1100, 0x115f], [0x231a, 0x231b], [0x2329, 0x232a], [0x23e9, 0x23ec], [0x23f0, 0x23f0], [0x23f3, 0x23f3],
  [0x25fd, 0x25fe], [0x2614, 0x2615], [0x2648, 0x2653], [0x267f, 0x267f], [0x2693, 0x2693], [0x26a1, 0x26a1],
  [0x26aa, 0x26ab], [0x26bd, 0x26be], [0x26c4, 0x26c5], [0x26ce, 0x26ce], [0x26d4, 0x26d4], [0x26ea, 0x26ea],
  [0x26f2, 0x26f3], [0x26f5, 0x26f5], [0x26fa, 0x26fa], [0x26fd, 0x26fd], [0x2705, 0x2705], [0x270a, 0x270b],
  [0x2728, 0x2728], [0x274c, 0x274c], [0x274e, 0x274e], [0x2753, 0x2755], [0x2757, 0x2757], [0x2795, 0x2797],
  [0x27b0, 0x27b0], [0x27bf, 0x27bf], [0x2b1b, 0x2b1c], [0x2b50, 0x2b50], [0x2b55, 0x2b55], [0x2e80, 0x303e],
  [0x3041, 0x4dbf], [0x4e00, 0xa4cf], [0xa960, 0xa97f], [0xac00, 0xd7a3], [0xf900, 0xfaff], [0xfe10, 0xfe19],
  [0xfe30, 0xfe6f], [0xff00, 0xff60], [0xffe0, 0xffe6], [0x1f004, 0x1f004], [0x1f0cf, 0x1f0cf], [0x1f18e, 0x1f18e],
  [0x1f191, 0x1f19a], [0x1f200, 0x1f320], [0x1f32d, 0x1f335], [0x1f337, 0x1f37c], [0x1f37e, 0x1f393],
  [0x1f3a0, 0x1f3ca], [0x1f3cf, 0x1f3d3], [0x1f3e0, 0x1f3f0], [0x1f3f4, 0x1f3f4], [0x1f3f8, 0x1f43e],
  [0x1f440, 0x1f440], [0x1f442, 0x1f4fc], [0x1f4ff, 0x1f53d], [0x1f54b, 0x1f54e], [0x1f550, 0x1f567],
  [0x1f57a, 0x1f57a], [0x1f595, 0x1f596], [0x1f5a4, 0x1f5a4], [0x1f5fb, 0x1f64f], [0x1f680, 0x1f6c5],
  [0x1f6cc, 0x1f6cc], [0x1f6d0, 0x1f6d2], [0x1f6d5, 0x1f6d7], [0x1f6dc, 0x1f6df], [0x1f6eb, 0x1f6ec],
  [0x1f6f4, 0x1f6fc], [0x1f7e0, 0x1f7eb], [0x1f90c, 0x1f93a], [0x1f93c, 0x1f945], [0x1f947, 0x1f9ff],
  [0x1fa70, 0x1faff], [0x20000, 0x3fffd],
]
const JOINER = 0x200d
const EMOJI_STYLE = 0xfe0f

function codeWidth(code: number): number {
  if (code < 0x300) return code < 0x20 || (code >= 0x7f && code < 0xa0) || code === 0xad ? 0 : 1
  if ((code >= 0x4e00 && code <= 0x9fff) || (code >= 0xff01 && code <= 0xff60)) return 2
  if (code >= 0x200b && code <= 0x200f) return 0
  if (code >= 0xfe00 && code <= 0xfe0f) return 0
  if (/\p{M}/u.test(String.fromCodePoint(code))) return 0
  return WIDE.some(([from, to]) => code >= from && code <= to) ? 2 : 1
}

type Glyph = { text: string; width: number }

// 组合符号、变体选择符和零宽连接的表情跟在前一个字后面，不单独断开。
function glyphs(text: string): Glyph[] {
  const out: Glyph[] = []
  let joined = false
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0
    const width = codeWidth(code)
    const last = out.at(-1)
    if (last && (width === 0 || joined || (code >= 0x1f3fb && code <= 0x1f3ff))) {
      last.text += ch
      if (code === EMOJI_STYLE) last.width = 2
    } else out.push({ text: ch, width })
    joined = code === JOINER
  }
  return out
}

export const widthOf = (text: string): number => glyphs(text).reduce((n, g) => n + g.width, 0)
export const rowWidth = (row: Row): number => row.reduce((n, s) => n + widthOf(s.text), 0)

export function truncate(text: string, max: number): string {
  if (widthOf(text) <= max) return text
  let out = ''
  let used = 0
  for (const g of glyphs(text)) {
    if (used + g.width > max - 1) break
    out += g.text
    used += g.width
  }
  return `${out}…`
}

const NOT_FIRST = new Set('，。、；：？！）】》〉」』〕］｝”’％‰℃,.;:!?)]}%…—～·')
const NOT_LAST = new Set('（【《〈「『〔［｛“‘([{')
const SOFT = new Set('/\\-_=&?,.')

type Cell = Glyph & { style: Style }

function mayBreak(a: Cell, b: Cell): boolean {
  if (a.text === ' ' || b.text === ' ') return true
  if (NOT_FIRST.has(b.text) || NOT_LAST.has(a.text)) return false
  return a.width === 2 || b.width === 2
}

const sameStyle = (a: Style, b: Style): boolean =>
  a.color === b.color && a.bold === b.bold && a.italic === b.italic && a.strike === b.strike && a.underline === b.underline && a.href === b.href

function toRow(cells: readonly Cell[]): Row {
  const row: Row = []
  let last: Seg | undefined
  let style: Style | undefined
  for (const c of cells) {
    if (last && style && (style === c.style || sameStyle(style, c.style))) last.text += c.text
    else {
      last = { ...c.style, text: c.text }
      style = c.style
      row.push(last)
    }
  }
  return row
}

function wrapLine(cells: readonly Cell[], width: number): Row[] {
  const rows: Row[] = []
  let start = 0
  while (start < cells.length) {
    let end = start
    let used = 0
    for (let c = cells[end]; c && (used + c.width <= width || end === start); c = cells[++end]) used += c.width
    if (end >= cells.length) {
      rows.push(toRow(cells.slice(start)))
      break
    }
    let cut = 0
    let soft = 0
    for (let i = end; i > start && !cut; i--) {
      const a = cells[i - 1]
      const b = cells[i]
      if (!a || !b) continue
      if (mayBreak(a, b)) cut = i
      else if (!soft && SOFT.has(a.text) && !SOFT.has(b.text)) soft = i
    }
    // 长路径、长网址：整词挪到下一行会空出一大截时，改在分隔符处断开。
    if (!cut || (soft && cut - start < (end - start) * 0.6)) cut = soft || cut || end
    let stop = cut
    while (stop > start && cells[stop - 1]?.text === ' ') stop--
    if (stop > start) rows.push(toRow(cells.slice(start, stop)))
    start = cut
    while (cells[start]?.text === ' ') start++
  }
  return rows
}

// 自己按显示宽度换行：中文可在字间断开，标点不落行首，英文单词不拆。
export function wrap(segs: readonly Seg[], width: number): Row[] {
  const lines: Cell[][] = [[]]
  for (const { text, ...style } of segs) {
    text.split('\n').forEach((part, i) => {
      if (i) lines.push([])
      for (const g of glyphs(part)) lines.at(-1)?.push({ ...g, style })
    })
  }
  return lines.flatMap(l => (l.length ? wrapLine(l, Math.max(2, width)) : [[]]))
}

// 代码按原样保留空格，只在放不下时硬切。
export function chop(row: Row, width: number): Row[] {
  const rows: Row[] = []
  let cur: Cell[] = []
  let used = 0
  for (const { text, ...style } of row) {
    for (const g of glyphs(text)) {
      if (used + g.width > width && cur.length) {
        rows.push(toRow(cur))
        cur = []
        used = 0
      }
      cur.push({ ...g, style })
      used += g.width
    }
  }
  rows.push(toRow(cur))
  return rows
}
