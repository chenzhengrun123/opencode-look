declare module 'claude-code' {
  interface PluginState {
    'opencode-look': {
      // 单个工具行是否被点开；工具行和它的结果共用同一个 id。
      open: StateFamily<boolean>
      // 这条用户消息是否带了图片。
      images: StateFamily<boolean>
      // 每个工具调用前后的思考次数，按调用 id 记。
      thoughts: StateFamily<number>
      // 每轮的模型和速度，按这一轮的毫秒数记：用时行上只有这个数能对上。
      turns: StateFamily<{ model: string; speed: number } | null>
    }
  }
}
