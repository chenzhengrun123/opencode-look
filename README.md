# opencode-look

让 Claude Code 终端对话区呈现 **OpenCode 经典布局与深色配色**，界面文案为简体中文。

插件只负责调整终端显示样式，不修改任何对话内容；不联网、不执行外部命令、不读写本地文件。

![opencode-look 终端效果预览](assets/preview.png)

## 核心特性

- **用户消息块**：整块 `#141414` 深灰背景搭配左侧 `#9d7cd8` 紫色竖条，层次分明，保留图片标记。
- **清爽 Markdown 正文**：无多余边框；标题紫色、粗体橙色、行内代码绿色、列表符号桃色；表格绘制成完整方框并针对中英文混排对齐与按字换行；代码块保留缩进与语法高亮。
- **工具调用单行折叠**：将连续工具调用汇总为一行中文灰字（如 `+ 1 条命令、2 次编辑、2 次思考、3 次读取`）；报错以红字突出显示关键原因；改动对比、授权框、提问框等交互组件保持原生。
- **回合统计状态行**：每轮回复结束后显示 `Claude · Opus · 12.4 秒 · 52.1 tok/s`（速度含首字等待时间；恢复旧会话无记录时仅显示用时）。
- **配套深色主题**：附带同色系「OpenCode 深色」主题，统一输入框边框、高亮选中、代码差异和状态提示配色。

## 安装方式

### 方式一：通过插件市场安装（推荐）

在终端中执行：

```bash
claude plugin marketplace add chenzhengrun123/opencode-look
claude plugin install opencode-look@opencode-look
```

如果使用 Claude Code 2.1.275 及以上版本，也可直接在会话内一行安装：

```text
/plugin install opencode-look --marketplace chenzhengrun123/opencode-look
```

### 方式二：本地开发与临时试用

```bash
git clone https://github.com/chenzhengrun123/opencode-look.git
cd opencode-look
claude --plugin-dir ./opencode-look
```

## 使用说明

- **切换深色主题**：在 Claude Code 中运行 `/theme`，选择 **OpenCode 深色**。
- **展开工具详情**：
  - 点击单个折叠的工具行，可展开或收起原生输出。
  - 按 `ctrl+o` 可切换展开全部工具调用与完整记录。
- **作用范围与隐私**：仅对终端界面生效，桌面端等非终端环境自动保持原生。为统计用时、输出速度与思考次数，插件仅在当前会话内存中读取单次回答的耗时、用量与内容类型，不落盘、不外传。

## 开发与自测

在仓库根目录执行以下命令进行清单校验与单元测试：

```bash
# 校验 marketplace 清单
claude plugin validate .

# 校验插件清单与钩子
claude plugin validate ./opencode-look

# 运行单元测试
claude plugin test ./opencode-look
```

## 开源致谢与许可

本项目基于 **MIT** 协议开源，完整许可文本见 [LICENSE](LICENSE)。

- 配色方案、边距节奏与工具汇总顺序参考自 [anomalyco/opencode](https://github.com/anomalyco/opencode)（MIT，提交 `a71447e7e9`）。
- 核心排版框架改编自 [GarvitNangru/claude-code-mods](https://github.com/GarvitNangru/claude-code-mods) 中的 `readable-layout`（MIT，Copyright (c) 2026 Garvit Nangru）。
- 工具行（`ToolUse` / `ToolGroup`）渲染方式与图片消息识别参考自 [hellosverre/claude-skins](https://github.com/hellosverre/claude-skins)（MIT，Copyright (c) 2026 hellosverre）。
