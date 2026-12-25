// 数一段连续过程里的思考：遇到正文或新消息就断开，与 opencode 的合并范围一致。
type Run = { last?: string; waiting: number }
type Block = { readonly type: string; readonly [field: string]: unknown }

export function thoughtCounter() {
  const runs = new Map<string, Run>()
  return {
    reset: (loop: string): void => void runs.delete(loop),
    // 返回要给哪些工具调用加上几次思考。
    see(loop: string, blocks: readonly Block[]): [id: string, count: number][] {
      const run = runs.get(loop) ?? { waiting: 0 }
      runs.set(loop, run)
      const found: [string, number][] = []
      for (const b of blocks) {
        if (b.type === 'thinking' || b.type === 'redacted_thinking') {
          if (run.last) found.push([run.last, 1])
          else run.waiting++
        } else if (b.type === 'tool_use' && typeof b.id === 'string') {
          if (run.waiting) found.push([b.id, run.waiting])
          run.waiting = 0
          run.last = b.id
        } else if (b.type === 'text' && typeof b.text === 'string' && b.text.trim()) {
          run.waiting = 0
          delete run.last
        }
      }
      return found
    },
  }
}

// claude-opus-5-6-20261101 → Opus 5.6；认不出的原样显示。
export function modelName(id: string): string {
  const [, family = '', major = '', minor] = /^claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?:-\d{8})?(?:\[\w+\])?$/.exec(id) ?? []
  return family ? `${family[0]?.toUpperCase()}${family.slice(1)} ${major}${minor ? `.${minor}` : ''}` : id
}
