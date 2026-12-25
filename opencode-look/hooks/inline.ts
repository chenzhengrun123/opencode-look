// 行内解析（粗体、斜体、代码、链接）沿用 readable-layout 的实现，输出改为带颜色的文字段。
import { codePieces, linkPieces, type Piece, type Places } from './links'
import { C, type Seg, type Style } from './palette'

type Span =
  | string
  | { kind: 'strong' | 'em' | 'del'; children: Span[] }
  | { kind: 'code'; text: string }
  | { kind: 'link'; href: string; children: Span[] }
type Found = { span: Span; end: number } | undefined

const DELIMS = '*_~'
const PUNCT = /[!-/:-@[-`{-~]/
const WORD = /[\p{L}\p{N}]/u
const LINKABLE = /^(?:https?|file):/i

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', '#39': "'" }
const decode = (s: string): string => s.replace(/&(amp|lt|gt|quot|nbsp|#39);/g, (all, name: string) => ENTITY[name] ?? all)

type Outer = Exclude<Span, string | { kind: 'code' }>

const styled = (pieces: Piece[], style: Style): Seg[] =>
  pieces.map(p => (typeof p === 'string' ? { ...style, text: p } : { ...style, text: p.text, href: p.href }))

function flatten(spans: Span[], style: Style, places: Places): Seg[] {
  return spans.flatMap((s): Seg[] => {
    if (typeof s === 'string') {
      const text = decode(s)
      return style.href ? [{ ...style, text }] : styled(linkPieces(text, places), style)
    }
    if (s.kind === 'code') {
      const code = { ...style, color: C.green }
      return style.href ? [{ ...code, text: s.text }] : styled(codePieces(s.text, places), code)
    }
    return nested(s, style, places)
  })
}

function nested(s: Outer, style: Style, places: Places): Seg[] {
  if (s.kind === 'strong') return flatten(s.children, { ...style, bold: true, color: style.bold ? style.color : C.orange }, places)
  if (s.kind === 'em') return flatten(s.children, { ...style, italic: true, color: style.color ?? C.yellow }, places)
  if (s.kind === 'del') return flatten(s.children, { ...style, strike: true, color: C.muted }, places)
  if (s.kind !== 'link') return []
  if (!LINKABLE.test(s.href)) return flatten(s.children, style, places)
  const link = { ...style, color: C.cyan, underline: true, href: s.href }
  return s.children.length ? flatten(s.children, link, places) : [{ ...link, text: s.href }]
}

// base 是整段的基础样式（例如标题的紫色粗体）；本来就是粗体时，里面的 ** 不再换色。
export const inline = (src: string, places: Places, base: Style = {}): Seg[] =>
  flatten(parseInline(src.replace(/<br\s*\/?>/gi, '\n')), base, places).filter(s => s.text)

function parseInline(src: string): Span[] {
  const out: Span[] = []
  let buf = ''
  const push = (span: Span) => {
    if (buf) out.push(buf)
    buf = ''
    out.push(span)
  }
  let i = 0
  while (i < src.length) {
    const c = src.charAt(i)
    const next = src.charAt(i + 1)
    if (c === '\\' && next && (PUNCT.test(next) || next === '\n')) {
      buf += next
      i += 2
      continue
    }
    if (c === '`') {
      const run = runLength(src, i, '`')
      const close = codeClose(src, i + run, run)
      if (close < 0) {
        buf += src.slice(i, i + run)
        i += run
        continue
      }
      push({ kind: 'code', text: trimCode(src.slice(i + run, close)) })
      i = close + run
      continue
    }
    const delim = DELIMS.includes(c)
    const found: Found = c === '[' ? link(src, i) : c === '<' ? autolink(src, i) : delim ? delimited(src, i, c) : undefined
    if (found) {
      push(found.span)
      i = found.end
      continue
    }
    const run = delim ? runLength(src, i, c) : 1
    buf += src.slice(i, i + run)
    i += run
  }
  if (buf) out.push(buf)
  return out
}

function delimited(src: string, i: number, ch: string): Found {
  const run = runLength(src, i, ch)
  const size = ch === '~' ? (run === 2 ? 2 : 0) : run === 1 ? 1 : run <= 3 ? 2 : 0
  const after = src.charAt(i + run)
  if (!size || !after || /\s/.test(after)) return
  if (ch === '_' && WORD.test(src.charAt(i - 1))) return

  let j = i + run
  while (j < src.length) {
    const c = src.charAt(j)
    if (c === '\\') {
      j += 2
      continue
    }
    if (c === '`') {
      j = skipCode(src, j)
      continue
    }
    if (c !== ch) {
      j++
      continue
    }
    const len = runLength(src, j, ch)
    const fits = size === 1 ? len === 1 || len >= 3 : len >= 2
    if (fits && !/\s/.test(src.charAt(j - 1)) && !(ch === '_' && WORD.test(src.charAt(j + len)))) {
      const inner = src.slice(i + size, j + len - size)
      if (!inner.trim()) return
      const kind = ch === '~' ? 'del' : size === 2 ? 'strong' : 'em'
      return { span: { kind, children: parseInline(inner) }, end: j + len }
    }
    j += len
  }
}

function link(src: string, i: number): Found {
  let depth = 0
  let j = i
  for (; j < src.length; j++) {
    const c = src.charAt(j)
    if (c === '\\') j++
    else if (c === '`') j = skipCode(src, j) - 1
    else if (c === '[') depth++
    else if (c === ']' && --depth === 0) break
  }
  if (j >= src.length || src.charAt(j + 1) !== '(') return
  let k = j + 2
  for (let parens = 1; k < src.length; k++) {
    const c = src.charAt(k)
    if (c === '\\') k++
    else if (c === '(') parens++
    else if (c === ')' && --parens === 0) break
  }
  if (k >= src.length) return
  const dest = src.slice(j + 2, k).trim()
  const href = /^<([^>]*)>/.exec(dest)?.[1] ?? dest.split(/\s+/)[0]
  if (!href) return
  return { span: { kind: 'link', href, children: parseInline(src.slice(i + 1, j)) }, end: k + 1 }
}

function autolink(src: string, i: number): Found {
  const m = /^<((?:https?|file):[^\s<>]+)>/i.exec(src.slice(i))
  if (!m?.[1]) return
  return { span: { kind: 'link', href: m[1], children: [m[1]] }, end: i + m[0].length }
}

function runLength(src: string, i: number, ch: string): number {
  let n = 0
  while (src.charAt(i + n) === ch) n++
  return n
}

function codeClose(src: string, from: number, run: number): number {
  for (let k = src.indexOf('`', from); k >= 0; ) {
    const len = runLength(src, k, '`')
    if (len === run) return k
    k = src.indexOf('`', k + len)
  }
  return -1
}

function skipCode(src: string, j: number): number {
  const run = runLength(src, j, '`')
  const close = codeClose(src, j + run, run)
  return close < 0 ? j + run : close + run
}

function trimCode(code: string): string {
  const flat = code.replace(/\n/g, ' ')
  return /^ .*[^ ].* $/.test(flat) ? flat.slice(1, -1) : flat
}
