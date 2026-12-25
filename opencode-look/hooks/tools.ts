type Kind = { name: string; unit: string }

const COMMAND: Kind = { name: '命令', unit: '条命令' }
const READ: Kind = { name: '读取', unit: '次读取' }
const EDIT: Kind = { name: '编辑', unit: '次编辑' }
const SEARCH: Kind = { name: '搜索', unit: '次搜索' }
const WEB: Kind = { name: '联网', unit: '次联网' }
const EXTENSION: Kind = { name: '扩展', unit: '次扩展调用' }
const OTHER: Kind = { name: '工具', unit: '次其他工具' }
const THOUGHT = '次思考'
// 先后顺序照 opencode：命令、编辑、思考、读取、其余。
const ORDER = [COMMAND.unit, EDIT.unit, THOUGHT, READ.unit, SEARCH.unit, WEB.unit, EXTENSION.unit, OTHER.unit]

const KINDS: Record<string, Kind> = {
  Bash: COMMAND,
  PowerShell: COMMAND,
  Read: READ,
  Edit: EDIT,
  MultiEdit: EDIT,
  NotebookEdit: EDIT,
  Write: { name: '写入', unit: EDIT.unit },
  Glob: SEARCH,
  Grep: SEARCH,
  LS: SEARCH,
  WebFetch: WEB,
  WebSearch: WEB,
}

// 没有列出的工具（子代理、待办、计划、提问等）有自己的动态界面，交回原生显示。
export const kindOf = (tool: string): Kind | undefined => (tool.startsWith('mcp__') ? EXTENSION : KINDS[tool])
export const isEdit = (tool: string): boolean => kindOf(tool)?.unit === EDIT.unit

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
const str = (value: unknown): string => (typeof value === 'string' ? value : '')

const oneLine = (text: string): string => {
  const [first = '', ...rest] = text.trim().split(/\r?\n/)
  return clean(first) + (rest.length ? ' …' : '')
}
// 终端控制字符不能进入界面文字。
export const clean = (text: string): string => text.replace(/\t/g, ' ').replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim()

export function shorten(path: string, cwd: string | undefined): string {
  const full = path.replace(/\\/g, '/')
  const root = (cwd ?? '').replace(/\\/g, '/').replace(/\/+$/, '')
  return root && full.toLowerCase().startsWith(`${root.toLowerCase()}/`) ? full.slice(root.length + 1) : path
}

export function targetOf(tool: string, input: unknown, cwd: string | undefined): string {
  const f = record(input)
  if (tool.startsWith('mcp__')) return tool.split('__').slice(1).join(' · ')
  switch (tool) {
    case 'Bash':
    case 'PowerShell':
      return oneLine(str(f.command))
    case 'Grep':
    case 'Glob':
      return oneLine(str(f.pattern) + (str(f.path) ? `（在 ${shorten(str(f.path), cwd)}）` : ''))
    case 'WebFetch':
      return oneLine(str(f.url).replace(/^https?:\/\//, ''))
    case 'WebSearch':
      return oneLine(str(f.query))
    default:
      return oneLine(shorten(str(f.file_path) || str(f.notebook_path) || str(f.path), cwd))
  }
}

export function countLine(tools: readonly string[], thoughts = 0): string {
  const counts = new Map<string, number>(thoughts ? [[THOUGHT, thoughts]] : [])
  for (const tool of tools) {
    const { unit } = kindOf(tool) ?? OTHER
    counts.set(unit, (counts.get(unit) ?? 0) + 1)
  }
  // 顺序固定，运行中计数增加时不会跳来跳去。
  return ORDER.flatMap(unit => (counts.has(unit) ? [`${counts.get(unit)} ${unit}`] : [])).join('、')
}

export const nameOf = (tool: string): string => kindOf(tool)?.name ?? tool

const ERROR_WORDS = /error|fatal|denied|not found|no such|cannot|can't|failed|invalid|unknown|refused|错误|失败|拒绝|找不到|不存在|无法|异常/i

// 报错里最值得看的一行：先找点名错误的，否则取最后一行。
export function errorLine(output: unknown): string {
  const f = record(output)
  const text = typeof output === 'string' ? output : str(f.stderr) || str(f.stdout)
  const lines = text
    .replace(/<\/?tool_use_error>/g, '')
    .split(/\r?\n/)
    .map(clean)
    .filter(l => l && !/^(?:Error: )?Exit code -?\d+$/.test(l))
  return lines.find(l => ERROR_WORDS.test(l)) ?? lines.at(-1) ?? '执行失败'
}

// 这些结果带着必须看到的信息，不收起。
export function mustShow(output: unknown): boolean {
  const f = record(output)
  return typeof f.backgroundTaskId === 'string' || f.isImage === true || f.interrupted === true
}

export function duration(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const parts = [h ? `${h} 小时` : '', m ? `${m} 分` : '', s % 60 || s < 60 ? `${s % 60} 秒` : '']
  return parts.filter(Boolean).join(' ')
}
