// 颜色取自 opencode 官方仓库的 opencode-classic.json（v2.4.0 之前的默认深色主题）。
export const C = {
  text: '#eeeeee',
  muted: '#808080',
  border: '#484848',
  panel: '#141414',
  purple: '#9d7cd8',
  green: '#7fd88f',
  orange: '#f5a742',
  peach: '#fab283',
  cyan: '#56b6c2',
  yellow: '#e5c07b',
  red: '#e06c75',
} as const

// 一段同样式的文字；没有 color 时用正文色。
export type Seg = {
  text: string
  color?: string
  bold?: boolean
  italic?: boolean
  strike?: boolean
  underline?: boolean
  href?: string
}
export type Style = Omit<Seg, 'text'>
export type Row = Seg[]
