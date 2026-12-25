import { describe, expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On, PromptOrigin, RenderElement } from 'claude-code'

import { parse } from '../hooks/blocks'
import { layout } from '../hooks/layout'
import { modelName } from '../hooks/turns'
import { rowWidth, widthOf, wrap } from '../hooks/width'

const PLUGIN = 'opencode-look'
const GREEN = '#7fd88f'
const ORANGE = '#f5a742'
const PEACH = '#fab283'
const PURPLE = '#9d7cd8'
const RED = '#e06c75'
const GRAY = '#808080'
const NO_PLACES = { paths: false }

type Node = { type?: string; props?: Record<string, unknown>; children?: unknown[] }

// 站在插件下面，代表 Claude Code 原生的画法。
function engine(on: On): void {
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{`原生 ${e.component}${e.component === 'UserMessage' ? `[${e.props.text}]` : ''}`}</Text>
  })
}

const textOf = (node: unknown): string =>
  typeof node === 'string' ? node : ((node as Node)?.children ?? []).map(textOf).join('')

const walk = (node: unknown, visit: (n: Node) => void): void => {
  if (!node || typeof node !== 'object') return
  visit(node as Node)
  for (const c of (node as Node).children ?? []) walk(c, visit)
}

const colored = (tree: unknown, color: string): string[] => {
  const out: string[] = []
  walk(tree, n => {
    if (n.type === 'Text' && n.props?.color === color) out.push(textOf(n))
  })
  return out
}

const lines = (tree: RenderElement): string[] => ((tree as Node).children ?? []).map(textOf)
const isNative = (tree: RenderElement): boolean => textOf(tree).startsWith('原生')

const reply = async ($: Engine, text: string, columns = 80, surface: 'terminal' | 'desktop' = 'terminal') => {
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface,
    component: 'AssistantMessage',
    props: { text, isFirstOfReply: true },
    viewport: { columns, rows: 30 },
  })
  return ui.drawn()
}

const prompt = ($: Engine, text: string, origin: PromptOrigin = { kind: 'composer' }, requestId = 'u1', surface: 'terminal' | 'desktop' = 'terminal') =>
  $.ui.mount({
    plugin: PLUGIN,
    surface,
    component: 'UserMessage',
    requestId,
    props: { text, origin, isExpanded: true },
    viewport: { columns: 60, rows: 30 },
  })

describe('换行', () => {
  test('中文长文按宽度断行，标点不落行首，英文单词不拆，内容一字不少', () => {
    const text =
      '我会检查密钥是否生效，把 Sol 主代理和 Fable 建模子代理都设为 high、400k 上下文并开启自动压缩，再分别做小请求测试。配置不代表上游接口一定支持（需要实测），我会区分 configuration 检查和实际连通结果。'
    for (let width = 12; width <= 90; width++) {
      const rows = wrap([{ text }], width).map(r => r.map(s => s.text).join(''))
      for (const r of rows) {
        expect(widthOf(r) <= width).toBe(true)
        expect(/^[，。、）]/.test(r)).toBe(false)
        expect(/（$/.test(r)).toBe(false)
      }
      expect(rows.join('').replace(/ /g, '')).toBe(text.replace(/ /g, ''))
      if (width >= 14) expect(rows.some(r => r.includes('configuration'))).toBe(true)
    }
  })

  test('一行尽量排满，不因中英混排留出大片空白', () => {
    const rows = wrap([{ text: '把 Sol 主代理和建模子代理都设为高强度并开启自动压缩再分别做小请求测试看看是否正常'.repeat(4) }], 60)
    for (const r of rows.slice(0, -1)) expect(rowWidth(r) >= 54).toBe(true)
  })

  test('长路径在分隔符处断开，表情按两格计算', () => {
    const path = 'C:/Users/me/AppData/Local/Temp/very-long-folder-name/another-folder/file.test.tsx'
    const rows = wrap([{ text: `见 ${path}` }], 30).map(r => r.map(s => s.text).join(''))
    expect(rows.every(r => widthOf(r) <= 30)).toBe(true)
    expect(rows.join('').replace(/ /g, '')).toBe(`见${path}`)
    expect(widthOf('👨‍👩‍👧')).toBe(2)
    expect(widthOf('⚠️')).toBe(2)
    expect(widthOf('中a')).toBe(3)
  })
})

const RICH = [
  '## 检查结果',
  '',
  '一共 **3 处** 问题，最关键的是 `demo-claude` 没绑定，**`key` 凭据**已改回。',
  '',
  '- **GPT**：已连通，`high` 成功',
  '- 两者均已配置：',
  '  - 上下文：**400,000**',
  '  - 自动压缩：已开启',
  '1. 第一步',
  '2. 第二步',
  '',
  '| 模型 | 状态 |',
  '| --- | ---: |',
  '| **Sol** | 正常 |',
  '| `fable` | 余额不足 |',
  '',
  '```python',
  'def run(x):',
  '    return "ok"  # 注释',
  '```',
  '',
  '> 引用一句',
].join('\n')

describe('助手正文', () => {
  test('标题、粗体、行内代码、列表符号各有颜色，标记符号不显示', async ($, on) => {
    engine(on)
    const tree = await reply($, RICH)
    expect(colored(tree, PURPLE)).toContain('检查结果')
    expect(colored(tree, ORANGE)).toContain('3 处')
    expect(colored(tree, ORANGE)).toContain('400,000')
    expect(colored(tree, GREEN)).toContain('demo-claude')
    expect(colored(tree, GREEN)).toContain('key')
    expect(colored(tree, PEACH)).toContain('- ')
    expect(colored(tree, PEACH)).toContain('2. ')
    const all = textOf(tree)
    for (const mark of ['**', '`', '##']) expect(all.includes(mark)).toBe(false)
    expect((tree as Node).props).toMatchObject({ paddingLeft: 5, marginTop: 1 })
    let hasBackground = false
    walk(tree, n => (hasBackground ||= n.props?.backgroundColor !== undefined))
    expect(hasBackground).toBe(false)
  })

  test('块之间空一行，列表项紧挨着，子项缩进两格', async ($, on) => {
    engine(on)
    const out = lines(await reply($, RICH))
    const from = out.indexOf('- GPT：已连通，high 成功')
    expect(out[from - 1]).toBe(' ')
    expect(out.slice(from, from + 6)).toEqual([
      '- GPT：已连通，high 成功',
      '- 两者均已配置：',
      '  - 上下文：400,000',
      '  - 自动压缩：已开启',
      ' ',
      '1. 第一步',
    ])
    expect(out.some((l, i) => l === ' ' && out[i + 1] === ' ')).toBe(false)
  })

  test('表格画成完整方框，中英文混排仍对齐，内容不丢', async ($, on) => {
    engine(on)
    for (const columns of [30, 60, 120]) {
      const grid = lines(await reply($, RICH, columns)).filter(l => /^[┌├└│].*[┐┤┘│]$/.test(l))
      expect(new Set(grid.map(widthOf)).size).toBe(1)
      expect(grid.length).toBe(7)
      expect(grid.join('')).toContain('余额不足')
    }
  })

  test('列太多放不下时改成清单，不丢内容', () => {
    const cols = Array.from({ length: 12 }, (_, i) => `列${i}`)
    const text = [cols, cols.map(() => '---'), cols.map((_, i) => `值${i}`)].map(r => `| ${r.join(' | ')} |`).join('\n')
    const out = layout(text, 40, NO_PLACES).map(r => r.map(s => s.text).join(''))
    expect(out).toContain('列11：值11')
  })

  test('代码块保留缩进并着色，不解析里面的标记', async ($, on) => {
    engine(on)
    const tree = await reply($, '说明：\n\n```python\ndef run(x):\n    return "**ok**"  # 注释\n```')
    const out = lines(tree)
    expect(out.slice(2)).toEqual(['def run(x):', '    return "**ok**"  # 注释'])
    expect(colored(tree, GREEN)).toEqual(['"**ok**"'])
    expect(colored(tree, PURPLE)).toEqual(['def', 'return'])
  })

  test('短句与长文同为白字', async ($, on) => {
    engine(on)
    const tree = await reply($, '先看一下配置。')
    expect(colored(tree, '#eeeeee')).toEqual(['先看一下配置。'])
    expect(colored(tree, GRAY)).toEqual([])
  })

  test('蛇形命名、算式和未配对的星号不会误当粗斜体', () => {
    const src = '设置 my_config_value 为 2 * 3 * 4，**未配对'
    expect(layout(src, 100, NO_PLACES)).toEqual([[{ text: src }]])
  })

  test('没闭合的代码块、只缩进两格的有序子项、任务列表都能画', () => {
    const text = '1. 甲\n  - 子项\n2. 乙\n\n- [x] 完成\n- [ ] 未做\n\n```js\nconst a = 1'
    const out = layout(text, 60, NO_PLACES).map(r => r.map(s => s.text).join(''))
    expect(out).toEqual(['1. 甲', '   - 子项', '2. 乙', '', '- [x] 完成', '- [ ] 未做', '', 'const a = 1'])
  })

  test('各种写法混在一起时，每行都不超宽、文字不丢', () => {
    const text = `${RICH}\n\n${'很长的一段话 with English words 和 \`inline_code_value\`，'.repeat(12)}\n\n---\n\n1. 甲\n\n   第二段\n\n   \`\`\`sh\n   npm run build -- --flag "$HOME/a"\n   \`\`\`\n2. 乙`
    for (const width of [20, 40, 77, 160]) {
      const rows = layout(text, width, NO_PLACES)
      expect(rows.every(r => rowWidth(r) <= width)).toBe(true)
      const all = rows.map(r => r.map(s => s.text).join('')).join('').replace(/[\s│]/g, '')
      for (const part of ['检查结果', '第二段', '引用一句', 'fable']) expect(all).toContain(part)
    }
    expect(parse(text).map(b => b.kind)).toEqual(['heading', 'para', 'list', 'list', 'table', 'code', 'quote', 'para', 'rule', 'list'])
  })

  test('摘要会注明，非终端界面原样放行', async ($, on) => {
    engine(on)
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      surface: 'terminal',
      component: 'AssistantMessage',
      props: { text: '做完了', isFirstOfReply: true, isSummary: true },
    })
    expect(textOf(await ui.drawn())).toContain('摘要')
    expect(lines(await ui.drawn())).toEqual(['做完了 · 摘要'])
    expect(isNative(await reply($, RICH, 80, 'desktop'))).toBe(true)
  })
})

test('一万字的回答也能很快排好', () => {
  const text = `${RICH}\n\n`.repeat(40)
  const from = performance.now()
  layout(text, 120, NO_PLACES)
  const ms = performance.now() - from
  expect(ms < 1000).toBe(true)
})

describe('用户消息', () => {
  test('多行消息：整块底色，竖条贯穿上下内边距，没有标题', async ($, on) => {
    engine(on)
    const tree = await (await prompt($, '第一行\n\n    缩进的第三行')).drawn()
    const boxes: Node[] = []
    walk(tree, n => n.type === 'Box' && boxes.push(n))
    expect(boxes.some(b => b.props?.backgroundColor === '#141414')).toBe(true)
    expect(boxes.some(b => b.props?.paddingY === 1 && b.props?.paddingX === 2)).toBe(true)
    expect(colored(tree, PURPLE)).toEqual(['┃\n┃\n┃\n┃\n┃'])
    expect((tree as Node).props).toMatchObject({ paddingX: 2, marginTop: 1 })
    expect(textOf(tree)).toContain('    缩进的第三行')
    expect(textOf(tree)).not.toContain('You')
  })

  test('长消息换行后，竖条行数与文字行数一致', async ($, on) => {
    engine(on)
    const tree = await (await prompt($, '这是一条比较长的消息，'.repeat(20))).drawn()
    const bar = colored(tree, PURPLE)[0]?.split('\n').length ?? 0
    expect(bar).toBe(colored(tree, '#eeeeee').length + 2)
  })

  test('带图片的消息：图片标记保留，引擎的图片行接在下面', async ($, on) => {
    engine(on)
    await $.session.append({
      door: 'prompt',
      uuid: 'img1',
      origin: { kind: 'composer' },
      message: {
        type: 'user',
        role: 'user',
        content: [
          { type: 'text', text: '[Image #7] 看这个' },
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AA==' } },
        ],
      },
    } as never)
    const tree = await (await prompt($, '[Image #7] 看这个', { kind: 'composer' }, 'img1')).drawn()
    expect(colored(tree, '#56b6c2')).toEqual(['[Image #7]'])
    expect(textOf(tree)).toContain('原生 UserMessage[]')
    const other = await (await prompt($, '没有图片', { kind: 'composer' }, 'u2')).drawn()
    expect(textOf(other)).not.toContain('原生')
  })

  test('恢复旧会话时没有来源标记的消息照样套上竖条，别的代理发来的不套', async ($, on) => {
    engine(on)
    const old = await (await prompt($, '旧会话里的话', { kind: 'unclassified' } as PromptOrigin, 'old1')).drawn()
    expect(colored(old, PURPLE)).toEqual(['┃\n┃\n┃'])
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      surface: 'terminal',
      component: 'UserMessage',
      requestId: 'mate1',
      props: { text: '队友消息', origin: { kind: 'unclassified' }, isExpanded: false, from: { kind: 'teammate', name: 'a' } },
      viewport: { columns: 80, rows: 30 },
    } as never)
    expect(isNative(await ui.drawn())).toBe(true)
  })

  test('后台通知和非终端界面原样放行', async ($, on) => {
    engine(on)
    expect(isNative(await (await prompt($, '构建完成', { kind: 'task-notification' })).drawn())).toBe(true)
    expect(isNative(await (await prompt($, '你好', { kind: 'composer' }, 'u3', 'desktop')).drawn())).toBe(true)
  })
})

const call = (tool: string, input: unknown, state: object = {}) => ({
  tool_use_id: 't1',
  tool,
  input,
  isRunning: false,
  isErrored: false,
  isInterrupted: false,
  ...state,
})

let mounted = 0
const nextId = () => `t${++mounted}`

const row = async ($: Engine, props: ReturnType<typeof call>, surface: 'terminal' | 'desktop' = 'terminal', requestId = nextId()) =>
  $.ui.mount({ plugin: PLUGIN, surface, component: 'ToolUse', requestId, props, viewport: { columns: 80, rows: 30 } })

const result = ($: Engine, tool: string, output: unknown, isErrored = false, requestId = nextId()) =>
  $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'ToolResult',
    requestId,
    props: { tool_use_id: requestId, tool, output, isErrored },
    viewport: { columns: 80, rows: 30 },
  })

describe('单个工具行', () => {
  test('运行中、成功、报错、中断', async ($, on) => {
    engine(on)
    const cases = [
      [{ isRunning: true }, '+ 命令 npm test · 运行中', GRAY],
      [{}, '+ 命令 npm test', GRAY],
      [{ isErrored: true, output: 'Exit code 1' }, '× 命令 npm test · 失败', RED],
      [{ isErrored: true, isInterrupted: true }, '+ 命令 npm test · 已中断', ORANGE],
    ] as const
    for (const [state, text, color] of cases) {
      const tree = await (await row($, call('Bash', { command: 'npm test' }, state))).drawn()
      expect(textOf(tree)).toBe(text)
      expect(colored(tree, color)).toEqual([text])
    }
  })

  test('点一下展开原生输出，再点收起', async ($, on) => {
    engine(on)
    const ui = await row($, call('Bash', { command: 'npm test' }), 'terminal', 'same')
    const out = await result($, 'Bash', { stdout: '全部通过', stderr: '', interrupted: false }, false, 'same')
    expect(textOf(await out.drawn())).toBe('')
    await ui.press({ key: 'toggle' })
    expect(textOf(await ui.drawn())).toBe('− 命令 npm test')
    expect(textOf(await out.drawn())).toBe('原生 ToolResult')
    await ui.press({ key: 'toggle' })
    expect(textOf(await out.drawn())).toBe('')
  })

  test('报错输出、改动对比、后台命令、提问和计划都保持原生', async ($, on) => {
    engine(on)
    const kept = [
      await result($, 'Bash', 'Exit code 1\nboom', true),
      await result($, 'Edit', { structuredPatch: [] }),
      await result($, 'Write', { structuredPatch: [] }),
      await result($, 'Bash', { stdout: '', backgroundTaskId: 'b1' }),
      await result($, 'AskUserQuestion', {}),
      await row($, call('AskUserQuestion', {})),
      await row($, call('ExitPlanMode', {})),
      await row($, call('Agent', {})),
      await row($, call('Bash', { command: 'ls' }, { isExpanded: true })),
      await row($, call('Bash', { command: 'ls' }), 'desktop'),
    ]
    for (const ui of kept) expect(isNative(await ui.drawn())).toBe(true)
  })

  test('目标写得简短：相对路径、多行命令只取首行、超长截断', async ($, on) => {
    engine(on)
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    mock.env(on, { WT_SESSION: 'x' })
    await $.session.start({ cwd: 'E:\\work', surface: 'terminal', isInteractive: true })
    const shown = async (tool: string, input: unknown) => textOf(await (await row($, call(tool, input))).drawn())
    expect(await shown('Edit', { file_path: 'E:\\work\\src\\a.ts' })).toBe('+ 编辑 src/a.ts')
    expect(await shown('Bash', { command: 'cd a\nls' })).toBe('+ 命令 cd a …')
    expect(await shown('mcp__github__search_code', {})).toBe('+ 扩展 github · search_code')
    expect(widthOf(await shown('Bash', { command: '很长的命令'.repeat(50) })) <= 75).toBe(true)
  })
})

const group = async ($: Engine, calls: ReturnType<typeof call>[], props: object = {}, surface: 'terminal' | 'desktop' = 'terminal') => {
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface,
    component: 'ToolGroup',
    props: { calls, isActive: false, isExpanded: false, isCallsOnly: true, ...props },
    viewport: { columns: 100, rows: 30 },
  })
  return ui.drawn()
}

describe('工具组', () => {
  const calls = [
    ...Array.from({ length: 5 }, () => call('Bash', { command: 'ls' })),
    call('Read', { file_path: '/a' }),
    call('Edit', { file_path: '/a' }),
    call('Write', { file_path: '/b' }),
  ]

  test('折叠时一行灰字中文计数，展开和非终端界面交回原生', async ($, on) => {
    engine(on)
    const tree = await group($, calls)
    expect(textOf(tree)).toBe('+ 5 条命令、2 次编辑、1 次读取')
    expect(colored(tree, GRAY)).toEqual(['+ 5 条命令、2 次编辑、1 次读取'])
    expect(isNative(await group($, calls, { isExpanded: true }))).toBe(true)
    expect(isNative(await group($, calls, {}, 'desktop'))).toBe(true)
  })

  test('运行中写出正在做什么', async ($, on) => {
    engine(on)
    const tree = await group($, [...calls, call('Grep', { pattern: 'TODO' }, { isRunning: true })], { isActive: true })
    expect(textOf(tree)).toBe('+ 5 条命令、2 次编辑、1 次读取、1 次搜索 · 正在搜索 TODO')
  })

  test('组里有报错时红字标出是哪个、为什么', async ($, on) => {
    engine(on)
    const bad = call('Bash', { command: 'npm test' }, { isErrored: true, output: 'Exit code 1\nrunning\nError: 找不到模块\n' })
    const tree = await group($, [...calls, bad], { isCallsOnly: false })
    expect(colored(tree, RED)).toEqual([' · 1 个失败', '× 命令 npm test：Error: 找不到模块'])
  })
})

test('报错行跳过退出码，取真正的原因；太长时最多两行', async ($, on) => {
  engine(on)
  const why = 'Get-ChildItem: 找不到路径“C:\\很长的目录\\'.concat('子目录\\'.repeat(8), '”，因为该路径不存在。')
  const bad = call('PowerShell', { command: 'ls ./x' }, { isErrored: true, output: `Error: Exit code 1\n${why}` })
  const red = colored(await group($, [bad]), RED).slice(1)
  expect(red.length).toBe(2)
  expect(red.join('')).toContain('因为该路径不存在')
  expect(red.join('')).not.toContain('Exit code')
  expect(red.every(l => widthOf(l) <= 98)).toBe(true)
})

const respond = ($: Engine, uuid: string, content: object[], agentId?: string) =>
  $.session.append({
    door: 'response',
    uuid,
    origin: { kind: 'model', model: 'claude-opus-5-6' },
    message: { type: 'assistant', role: 'assistant', content },
    ...(agentId ? { agentId } : {}),
  } as never)
const think = { type: 'thinking', thinking: '', signature: 'x' }
const use = (id: string) => ({ type: 'tool_use', id, name: 'Bash', input: {} })

test('思考次数算进汇总行，遇到正文断开，子代理的不混进来', async ($, on) => {
  engine(on)
  await respond($, 'a1', [think])
  await respond($, 'a2', [use('k1')])
  await respond($, 'b1', [think], '子代理')
  await respond($, 'a3', [think])
  await respond($, 'a4', [use('k2')])
  await respond($, 'a5', [think])
  await respond($, 'a6', [{ type: 'text', text: '说完了' }])
  await respond($, 'a7', [think])
  await respond($, 'a8', [use('k3')])
  const calls = (...ids: string[]) => ids.map(tool_use_id => ({ ...call('Bash', { command: 'ls' }), tool_use_id }))
  expect(textOf(await group($, calls('k1', 'k2')))).toBe('+ 2 条命令、3 次思考')
  expect(textOf(await group($, calls('k3')))).toBe('+ 1 条命令、1 次思考')
  expect(textOf(await group($, calls('没见过')))).toBe('+ 1 条命令')
})

test('模型编号写成好认的名字，认不出的原样显示', () => {
  expect(modelName('claude-opus-5-6')).toBe('Opus 5.6')
  expect(modelName('claude-haiku-5-5-20261001')).toBe('Haiku 5.5')
  expect(modelName('claude-sonnet-5-20260101')).toBe('Sonnet 5')
  expect(modelName('claude-opus-5-6[1m]')).toBe('Opus 5.6')
  expect(modelName('gpt-6.1-sol')).toBe('gpt-6.1-sol')
})

const footer = async ($: Engine, durationMs: number) => {
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'TurnDuration',
    props: { word: 'Baked', durationMs },
    viewport: { columns: 80, rows: 30 },
  })
  return ui.drawn()
}

describe('其他提示', () => {
  test('没有记录时末尾只写用时', async ($, on) => {
    engine(on)
    const shown = async (durationMs: number) => textOf(await footer($, durationMs))
    expect(await shown(1586_000)).toBe('Claude · 26 分 26 秒')
    expect(await shown(400)).toBe('Claude · 1 秒')
    expect(await shown(120_000)).toBe('Claude · 2 分')
    expect(await shown(7_500_000)).toBe('Claude · 2 小时 5 分')
  })

  test('末尾写出模型、用时和速度；子代理的回合不影响，回答内容原样通过', async ($, on) => {
    engine(on)
    const clock = mock.clock(on)
    const usage = { input_tokens: 1, output_tokens: 100, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, model: 'claude-opus-5-6' }
    on('turn.step', async function* (_, e) {
      await clock.advance(2000)
      yield { kind: 'text', index: 0, text: '你好' } as never
      return { turnId: e.turnId, index: e.index, answer: '你好', toolUses: [], stopReason: 'end_turn', usage } as never
    })
    on('turn.complete', (_, e) => ({ text: e.answer }))
    const step = async (index: number, agentId?: string) => {
      const got: unknown[] = []
      for await (const c of $.turn.step({ turnId: agentId ?? 'T', index, model: 'claude-opus-5-6', messageCount: 1, ...(agentId ? { agentId } : {}) })) got.push(c)
      return got
    }
    expect(await step(0)).toEqual([{ kind: 'text', index: 0, text: '你好' }])
    await step(0, '子代理')
    await step(1)
    const done = { answer: '你好', isAborted: false, reason: 'answer' as const }
    await $.turn.complete({ ...done, turnId: '子代理', agentId: '子代理', durationMs: 5000, usage: { ...usage, model: 'claude-haiku-5-5' } })
    expect((await $.turn.complete({ ...done, turnId: 'T', durationMs: 5001, usage })).text).toBe('你好')
    const tree = await footer($, 5001)
    expect(textOf(tree)).toBe('Claude · Opus 5.6 · 5 秒 · 25.0 tok/s')
    expect(colored(tree, PURPLE)).toEqual(['Claude'])
    expect(textOf(await footer($, 5000))).toBe('Claude · 5 秒')
  })
})
