import { atom, memberOf, read, update } from 'claude-code'
import type { Elements, Register, RenderChildren, RenderElement } from 'claude-code'

import { layout } from './layout'
import type { Places } from './links'
import { C, type Row, type Seg } from './palette'
import { countLine, duration, errorLine, isEdit, kindOf, mustShow, nameOf, targetOf } from './tools'
import { modelName, thoughtCounter } from './turns'
import { rowWidth, truncate, wrap } from './width'

type Ui = Pick<Elements['terminal'], 'Box' | 'Text' | 'Link'>

// 照 opencode：对话区左右各留 2 格（很窄时 1 格），竖条占 1 格，再空 2 格才是文字，所有文字落在同一列。
const PAD = 2
const edge = (columns: number | undefined): number => ((columns ?? 80) < 44 ? 1 : 2)
const indent = (columns: number | undefined): number => edge(columns) + 1 + PAD
const MAX_REPLY = 60000
const MAX_PROMPT = 20000
const MAX_FAILURES = 5
const MAX_CACHED = 60
const TYPED = new Set(['composer', 'bridge', 'sdk'])

// 恢复旧会话时，引擎把用户自己打的消息标成 unclassified；其他代理或会话发来的消息另带 from，仍交回原生。
const isTyped = ({ origin, from, task }: { origin: { kind: string }; from?: unknown; task?: unknown }): boolean =>
  TYPED.has(origin.kind) || (origin.kind === 'unclassified' && !from && !task)

const openAtom = atom({ plugin: 'opencode-look', key: 'open' } as const, false)
const imagesAtom = atom({ plugin: 'opencode-look', key: 'images' } as const, false)

const thoughtsAtom = atom({ plugin: 'opencode-look', key: 'thoughts' } as const, 0)
const turnsAtom = atom({ plugin: 'opencode-look', key: 'turns' } as const, null)

const room = (columns: number | undefined): number => Math.max(10, (columns ?? 80) - indent(columns) - edge(columns))

type Env = Record<'force' | 'wt' | 'program' | 'term' | 'vte', string | undefined>

// 沿用 readable-layout：终端画不了链接时，引擎会把整个地址印在旁边，所以只在支持的终端里把路径做成链接。
const drawsLinks = (env: Env): boolean => {
  if (env.force !== undefined) return env.force !== '0' && env.force !== 'false'
  if (env.wt) return true
  if (/^(?:iTerm\.app|WezTerm|vscode|ghostty)$/.test(env.program ?? '')) return true
  if (/^(?:xterm-kitty|xterm-ghostty|wezterm|alacritty|foot)/.test(env.term ?? '')) return true
  return Number(env.vte ?? 0) >= 5000
}

export const register: Register = on => {
  const places: Places = { paths: false }

  // 滚动、悬停会让同一段回答反复重画，排好的行留着复用。
  const cache = new Map<string, Row[]>()
  const laidOut = (text: string, width: number): Row[] => {
    const key = `${width}|${places.paths}|${text}`
    const rows = cache.get(key) ?? layout(text, width, places)
    cache.delete(key)
    cache.set(key, rows)
    if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value ?? '')
    return rows
  }

  on('session.start', async ($, e, next) => {
    const [force, wt, program, term, vte, home, profile] = await Promise.all([
      $.env.get('FORCE_HYPERLINK'),
      $.env.get('WT_SESSION'),
      $.env.get('TERM_PROGRAM'),
      $.env.get('TERM'),
      $.env.get('VTE_VERSION'),
      $.env.get('HOME'),
      $.env.get('USERPROFILE'),
    ])
    places.cwd = e.cwd
    places.home = home || profile
    places.paths = drawsLinks({ force, wt, program, term, vte })
    return next(e)
  })

  // 只计时，内容原样通过。思考多半不显示，照 opencode 的做法从发出请求算起，所以速度含等待首字的时间。
  const spent = new Map<string, number>()
  on('turn.step', async function* ($, e, next) {
    if (e.agentId !== undefined) return yield* next(e)
    const from = await $.clock.now()
    const result = yield* next(e)
    spent.set(e.turnId, (spent.get(e.turnId) ?? 0) + (await $.clock.now()) - from)
    return result
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) {
      const ms = spent.get(e.turnId) ?? 0
      spent.clear()
      const { usage } = e
      if (usage) {
        const speed = ms > 0 ? usage.output_tokens / (ms / 1000) : 0
        await update($, memberOf(turnsAtom, { requestId: String(e.durationMs) }), () => ({ model: usage.model, speed }))
      }
    }
    return next(e)
  })

  // 数思考次数；另外记下哪条消息带了图片，画消息时把引擎自己的图片行接在下面。
  const thoughts = thoughtCounter()
  on('session.append', async ($, e, next) => {
    const stored = await next(e)
    const loop = e.agentId ?? ''
    if (e.door === 'prompt') thoughts.reset(loop)
    if (e.door === 'response') {
      for (const [id, count] of thoughts.see(loop, e.message.content)) {
        await update($, memberOf(thoughtsAtom, { requestId: id }), was => was + count)
      }
    }
    if (e.door === 'prompt' && stored.uuid !== undefined && e.message.content.some(b => b.type === 'image')) {
      await update($, memberOf(imagesAtom, { requestId: stored.uuid }), () => true)
    }
    return stored
  })

  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    const text = tidy(e.props.text)
    if (e.surface !== 'terminal' || !isTyped(e.props) || !text || text.length > MAX_PROMPT) return next(e)
    const ui = $.ui.resolve(e)
    const { Box, Text } = ui
    const columns = e.viewport?.columns
    const rows = wrap(withImageMarks(text), room(columns) - PAD)
    const images = (await read($, memberOf(imagesAtom, e))) ? await next({ ...e, props: { ...e.props, text: '' } }) : undefined
    return (
      <Box flexDirection="column" marginTop={1} paddingX={edge(columns)}>
        <Box flexDirection="row" width="100%" backgroundColor={C.panel}>
          <Box width={1} flexShrink={0}>
            <Text color={C.purple}>{Array.from({ length: rows.length + 2 }, () => '┃').join('\n')}</Text>
          </Box>
          <Box flexDirection="column" flexGrow={1} flexShrink={1} paddingY={1} paddingX={PAD}>
            {drawRows(ui, rows)}
          </Box>
        </Box>
        {images ? <Box paddingLeft={PAD + 1}>{images}</Box> : []}
      </Box>
    )
  })

  on('ui.render', { component: 'AssistantMessage' }, ($, e, next) => {
    const text = tidy(e.props.text)
    if (e.surface !== 'terminal' || !text || text.length > MAX_REPLY) return next(e)
    const ui = $.ui.resolve(e)
    const { Box } = ui
    const width = room(e.viewport?.columns)
    return (
      <Box flexDirection="column" marginTop={1} paddingLeft={indent(e.viewport?.columns)}>
        {drawRows(ui, e.props.isSummary ? markSummary(laidOut(text, width), width) : laidOut(text, width))}
      </Box>
    )
  })

  on('ui.render', { component: 'ToolGroup' }, async ($, e, next) => {
    const { calls, isExpanded, isActive, isCallsOnly } = e.props
    if (e.surface !== 'terminal' || isExpanded || !calls.length) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    const width = room(e.viewport?.columns)
    const thought = await Promise.all(
      calls.flatMap(c => (c.tool_use_id ? [read($, memberOf(thoughtsAtom, { requestId: c.tool_use_id }))] : [])),
    )
    const failed = calls.filter(c => c.isErrored && !c.isInterrupted)
    const stopped = calls.filter(c => c.isInterrupted).length
    const running = calls.findLast(c => c.isRunning)
    const extra = isCallsOnly === false && !failed.length && !stopped ? ' · 含其他记录' : ''
    const now = running && isActive ? ` · 正在${nameOf(running.tool)} ${targetOf(running.tool, running.input, places.cwd)}` : ''
    return (
      <Box flexDirection="column" marginTop={1} paddingLeft={indent(e.viewport?.columns)}>
        <Text color={C.muted} wrap="truncate-end">
          {truncate(`+ ${countLine(calls.map(c => c.tool), thought.reduce((a, b) => a + b, 0))}${extra}${now}`, width - 24)}
          {failed.length ? <Text color={C.red}>{` · ${failed.length} 个失败`}</Text> : []}
          {stopped ? <Text color={C.orange}>{` · ${stopped} 个已中断`}</Text> : []}
        </Text>
        {failed.slice(0, MAX_FAILURES).flatMap(c =>
          failureRows(`${nameOf(c.tool)} ${truncate(targetOf(c.tool, c.input, places.cwd), Math.floor(width / 2))}：${errorLine(c.output)}`, width).map(l => (
            <Text color={C.red}>{l}</Text>
          )),
        )}
        {failed.length > MAX_FAILURES ? <Text color={C.red}>{`× 另有 ${failed.length - MAX_FAILURES} 个失败，ctrl+o 查看`}</Text> : []}
      </Box>
    )
  })

  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    const { tool, input, isRunning, isErrored, isInterrupted, isExpanded } = e.props
    if (e.surface !== 'terminal' || isExpanded || !kindOf(tool)) return next(e)
    const { Box, Text, Button } = $.ui.resolve(e)
    const open = memberOf(openAtom, e)
    const isOpen = await read($, open)
    const state = isInterrupted ? ' · 已中断' : isErrored ? ' · 失败' : isRunning ? ' · 运行中' : ''
    const color = isInterrupted ? C.orange : isErrored ? C.red : C.muted
    const mark = isErrored && !isInterrupted ? '×' : isOpen ? '−' : '+'
    const line = truncate(`${mark} ${nameOf(tool)} ${targetOf(tool, input, places.cwd)}`, room(e.viewport?.columns) - 10) + state
    const label = <Text color={color}>{line}</Text>
    const canToggle = !isRunning && !isErrored && !isInterrupted && !isEdit(tool)
    return (
      <Box marginTop={1} paddingLeft={indent(e.viewport?.columns)}>
        {canToggle ? (
          <Button key="toggle" plain onPress={() => update($, open, was => !was)}>
            {label}
          </Button>
        ) : (
          label
        )}
      </Box>
    )
  })

  // 成功的输出收进上面那一行；报错、改动对比、后台任务和图片照原样显示。
  on('ui.render', { component: 'ToolResult' }, async ($, e, next) => {
    const { tool, output, isErrored, isExpanded } = e.props
    if (e.surface !== 'terminal' || isExpanded || isErrored || !kindOf(tool) || isEdit(tool) || mustShow(output)) return next(e)
    if (await read($, memberOf(openAtom, e))) return next(e)
    const { Box } = $.ui.resolve(e)
    return <Box />
  })

  on('ui.render', { component: 'ToolProgress' }, ($, e, next) => {
    const key = /^\((.+) to run in background\)$/.exec(e.props.hint)?.[1]
    return next(key ? { ...e, props: { ...e.props, hint: `（${key} 转到后台运行）` } } : e)
  })

  on('ui.render', { component: 'Spinner' }, ($, e, next) => {
    if (e.surface !== 'terminal') return next(e)
    return next({ ...e, props: { ...e.props, word: DOING[e.props.mode] ?? '处理中' } })
  })

  on('ui.render', { component: 'TurnDuration' }, async ($, e, next) => {
    if (e.surface !== 'terminal' || e.props.isExpanded) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    const turn = await read($, memberOf(turnsAtom, { requestId: String(e.props.durationMs) }))
    const took = duration(e.props.durationMs)
    const waiting = (e.props.waitingFor?.agents.length ?? 0) + (e.props.waitingFor?.workflows ?? 0)
    return (
      <Box marginTop={1} paddingLeft={indent(e.viewport?.columns)}>
        {waiting ? (
          <Text color={C.muted}>{`等待 ${waiting} 个后台任务完成`}</Text>
        ) : (
          <Text color={C.muted} wrap="truncate-end">
            <Text color={C.purple}>Claude</Text>
            {(turn ? [modelName(turn.model), took, ...(turn.speed ? [`${turn.speed.toFixed(1)} tok/s`] : [])] : [took]).map(t => ` · ${t}`).join('')}
          </Text>
        )}
      </Box>
    )
  })
}

const DOING: Record<string, string> = {
  requesting: '请求中',
  thinking: '思考中',
  responding: '回答中',
  'tool-input': '准备工具',
  'tool-use': '执行中',
}

// 去掉首尾空行和终端控制字符，保留行首缩进。
const tidy = (text: string): string =>
  text
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, '    ')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, '')
    .replace(/^(?:[ ]*\n)+/, '')
    .trimEnd()

// 失败原因最多两行：长路径后面往往才是真正的原因。
function failureRows(text: string, width: number): string[] {
  const rows = wrap([{ text }], width - 2).map(r => r.map(s => s.text).join(''))
  const second = rows.length > 2 ? truncate(`${rows[1]}${rows[2]}`, width - 2) : rows[1]
  return [`× ${rows[0] ?? ''}`, ...(second ? [`  ${second}`] : [])]
}

// 引擎替正文做的摘要，在末尾用灰字注明，不另占一行。
function markSummary(rows: readonly Row[], width: number): Row[] {
  const mark: Seg = { text: ' · 摘要', color: C.muted }
  const last = rows.at(-1) ?? []
  return rowWidth(last) + 7 <= width ? [...rows.slice(0, -1), [...last, mark]] : [...rows, [{ ...mark, text: '· 摘要' }]]
}

const withImageMarks = (text: string): Seg[] =>
  text.split(/(\[Image #\d+\])/).filter(Boolean).map(t => (/^\[Image #\d+\]$/.test(t) ? { text: t, color: C.cyan } : { text: t }))

function drawRows(ui: Ui, rows: readonly Row[]): RenderChildren {
  return rows.map(r => drawRow(ui, r))
}

function drawRow({ Text, Link }: Ui, row: Row): RenderElement {
  return (
    <Text color={C.text}>
      {row.length
        ? row.map(({ text, href, color, bold, italic, strike, underline }) => {
            const inner = href ? <Link href={href}>{text}</Link> : text
            if (!href && !color && !bold && !italic && !strike && !underline) return text
            return (
              <Text
                color={color ?? C.text}
                {...(bold ? { bold } : {})}
                {...(italic ? { italic } : {})}
                {...(underline ? { underline } : {})}
                {...(strike ? { strikethrough: true } : {})}
              >
                {inner}
              </Text>
            )
          })
        : ' '}
    </Text>
  )
}
