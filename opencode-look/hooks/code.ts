import { C, type Row, type Seg } from './palette'

const words = (s: string) => new Set(s.split(' '))
const KEYWORDS = words(
  'abstract and as assert async await break case catch chan class const continue debugger declare def default defer del delete do elif else enum except export extends extern final finally fn for from func function global go goto if impl implements import in interface is lambda let loop match mod module mut namespace new nonlocal not of or package pass private protected pub public raise readonly return select self static struct super switch template this throw trait try type typedef typeof union unsafe use using var virtual void volatile where while with yield',
)
const SHELL_KEYWORDS = words('if then else elif fi for while until do done case esac in function select return export local set unset source')
const SQL_KEYWORDS = words(
  'select from where and or not insert into values update set delete create table alter drop index join left right inner outer on group by order having limit offset as distinct union all null is like between case when then else end primary key',
)
const CONSTANTS = words('true false null undefined None True False nil NaN Infinity')

type Family = 'c' | 'hash' | 'shell' | 'sql' | 'data' | 'diff'
const FAMILY: Record<string, Family> = {}
const put = (family: Family, names: string) => names.split(' ').forEach(n => (FAMILY[n] = family))
put('c', 'js jsx ts tsx javascript typescript mjs cjs java c h cpp cc c++ hpp cs csharp go golang rust rs swift kotlin kt php scala dart css scss less')
put('hash', 'py python rb ruby r perl elixir')
put('shell', 'sh bash shell zsh fish console powershell ps1 pwsh dockerfile makefile')
put('sql', 'sql mysql postgresql sqlite')
put('data', 'json jsonc json5 yaml yml toml ini conf')
put('diff', 'diff patch')

const STRING = /"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/y
const TEMPLATE = /`(?:\\[\s\S]|[^`\\])*`/y
const NUMBER = /(?:0[xX][\da-fA-F_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?)\b/y
const IDENT = /[\p{L}_$][\p{L}\p{N}_$]*/uy
const COMMENT: Record<Family, RegExp> = {
  c: /\/\/[^\n]*|\/\*[\s\S]*?\*\//y,
  hash: /#[^\n]*/y,
  shell: /#[^\n]*/y,
  sql: /--[^\n]*|\/\*[\s\S]*?\*\//y,
  data: /#[^\n]*|\/\/[^\n]*/y,
  diff: /(?!)/y,
}

const at = (re: RegExp, src: string, i: number): string | undefined => {
  re.lastIndex = i
  return re.exec(src)?.[0]
}

function tokens(src: string, family: Family): Seg[] {
  const out: Seg[] = []
  let plain = ''
  const push = (text: string, style: Omit<Seg, 'text'>) => {
    if (plain) out.push({ text: plain })
    plain = ''
    out.push({ ...style, text })
  }
  let i = 0
  let commandNext = true
  let defines = false
  while (i < src.length) {
    const ch = src.charAt(i)
    const before = src.charAt(i - 1)
    const commentHere = family === 'shell' || family === 'data' ? !before || /\s/.test(before) : true
    const comment = commentHere ? at(COMMENT[family], src, i) : undefined
    const string = comment === undefined ? (at(STRING, src, i) ?? (family === 'c' ? at(TEMPLATE, src, i) : undefined)) : undefined
    if (comment !== undefined) {
      push(comment, { color: C.muted, italic: true })
      i += comment.length
      continue
    }
    if (string !== undefined) {
      const isKey = family === 'data' && /^\s*:/.test(src.slice(i + string.length, i + string.length + 8))
      push(string, { color: isKey ? C.red : C.green })
      i += string.length
      commandNext = false
      continue
    }
    const variable = family === 'shell' ? /^\$(?:\{[^}\n]*\}|\w+)/.exec(src.slice(i, i + 80))?.[0] : undefined
    if (variable) {
      push(variable, { color: C.red })
      i += variable.length
      commandNext = false
      continue
    }
    const number = /[\w.-]/.test(before) ? undefined : at(NUMBER, src, i)
    if (number) {
      push(number, { color: C.orange })
      i += number.length
      commandNext = false
      continue
    }
    const ident = at(family === 'shell' ? /[\p{L}_.~\/-][^\s;|&()<>"'$`]*/uy : IDENT, src, i)
    if (ident) {
      const rest = src.slice(i + ident.length, i + ident.length + 8)
      if (family === 'shell') {
        if (SHELL_KEYWORDS.has(ident)) push(ident, { color: C.purple, italic: true })
        else if (commandNext) {
          push(ident, { color: C.peach })
          commandNext = false
        } else plain += ident
      } else if (CONSTANTS.has(ident)) push(ident, { color: C.orange })
      else if (family === 'data') {
        if (/^\s*[:=]/.test(rest) && /^[\s-]*$/.test(src.slice(src.lastIndexOf('\n', i - 1) + 1, i))) push(ident, { color: C.red })
        else plain += ident
      } else if (family === 'sql' ? SQL_KEYWORDS.has(ident.toLowerCase()) : KEYWORDS.has(ident)) {
        push(ident, { color: C.purple, italic: ident !== 'import' && ident !== 'export' })
        defines = /^(?:def|function|func|fn)$/.test(ident)
        i += ident.length
        continue
      } else if (defines) push(ident, { color: C.peach })
      else if (/^[A-Z]/.test(ident) && /[a-z]/.test(ident)) push(ident, { color: C.yellow })
      else if (family !== 'sql') push(ident, { color: C.red })
      else plain += ident
      defines = false
      i += ident.length
      continue
    }
    if (family === 'shell' && /[\n;|&(]/.test(ch)) commandNext = true
    if (family !== 'data' && /[=+*<>!&|%^~?\-,.;:]/.test(ch)) push(ch, { color: C.cyan })
    else plain += ch
    i++
  }
  if (plain) out.push({ text: plain })
  return out
}

const MAX_HIGHLIGHT = 20000

export function codeRows(lang: string, lines: readonly string[]): Row[] {
  const family = FAMILY[lang]
  const src = lines.join('\n')
  if (!family || src.length > MAX_HIGHLIGHT) return lines.map(text => [{ text }])
  if (family === 'diff') {
    return lines.map(text => {
      const color = text.startsWith('@@') ? C.cyan : /^\+/.test(text) ? C.green : /^-/.test(text) ? C.red : undefined
      return [color ? { text, color } : { text }]
    })
  }
  const rows: Row[] = [[]]
  for (const { text, ...style } of tokens(src, family)) {
    text.split('\n').forEach((part, i) => {
      if (i) rows.push([])
      if (part) rows.at(-1)?.push({ ...style, text: part })
    })
  }
  return rows
}
